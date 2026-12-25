const express = require("express");

const {
    addDoc,
    collection,
    doc,
    documentId,
    getFirestore,
    limit,
    orderBy,
    query,
    getDocs,
    runTransaction,
    startAfter,
    where
} = require("firebase/firestore");

const {db} = require("../config/connectDB");  

const bcrypt = require("bcrypt");

const router = express.Router();

const cookieParser = require("cookie-parser");

const jwt = require("jsonwebtoken");

//const {getUsers} = require("../config/utils");

const {checkUser} = require("../middleware/checkUser");
const {recalculateUserPostStats} = require("./postStats");

const FEED_PAGE_SIZE = 5;
const FEED_QUERY_SIZE = 10;
const SIX_HOURS_MS = 6 * 60 * 60 * 1000;
const ONE_MONTH_MS = 30 * 24 * 60 * 60 * 1000;

async function getFollowingUsernames(user)
{
    if (!user?.name)
    {
        return [];
    }

    const followingDocs = await getDocs(
        query(collection(getFirestore(db), "followers"), where("username", "==", user.name))
    );
    const following = followingDocs.docs[0]?.data().following;
    return Array.isArray(following) ? following : [];
}

async function getFeedPage(cursor)
{
    const postsCollection = collection(getFirestore(db), "posts");
    const posts = [];
    let queryCursor = cursor;
    let hasMoreDocuments = true;

    while (posts.length <= FEED_PAGE_SIZE && hasMoreDocuments)
    {
        const constraints = [
            orderBy("createdAt", "desc"),
            orderBy(documentId(), "desc")
        ]; // sort them based on date of creation
        if (queryCursor)
        {
            constraints.push(startAfter(queryCursor.createdAt, queryCursor.id));
        }
        constraints.push(limit(FEED_QUERY_SIZE));

        const pageDocs = await getDocs(query(postsCollection, ...constraints));
        if (pageDocs.empty)
        {
            break;
        }

        for (const post of pageDocs.docs)
        {
            const postData = post.data();
            if (postData.afterUrl && Number.isFinite(postData.createdAt))
            {
                posts.push(post);
            }
        }

        const lastPost = pageDocs.docs[pageDocs.docs.length - 1];
        queryCursor = {createdAt: lastPost.data().createdAt, id: lastPost.id};
        hasMoreDocuments = pageDocs.docs.length === FEED_QUERY_SIZE;
    }

    const hasMore = posts.length > FEED_PAGE_SIZE;
    const pagePosts = posts.slice(0, FEED_PAGE_SIZE);
    const lastPost = pagePosts[pagePosts.length - 1];
    const lastPostData = lastPost?.data();

    return {
        posts: pagePosts,
        hasMore,
        nextCursor: hasMore
            ? {createdAt: lastPostData.createdAt, id: lastPost.id}
            : null
    };
}

router.get("/", checkUser, async (req, res) => {

    const [page, followingUsernames] = await Promise.all([
        getFeedPage(null),
        getFollowingUsernames(req.user)
    ]);

    res.render("index.ejs", {
        title: "The Social Cleaners",
        user: req.user,
        posts: page.posts,
        hasMore: page.hasMore,
        nextCursor: page.nextCursor,
        followingUsernames
    });

});

router.get("/search", checkUser, async (req, res) => {
    const searchTerm = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const userDocs = await getDocs(collection(getFirestore(db), "users"));
    const users = userDocs.docs
        .map((userDoc) => {
            const userData = userDoc.data();
            return {
                username: userData.name,
                displayName: typeof userData.displayName === "string" ? userData.displayName : ""
            };
        })
        .filter((user) => typeof user.username === "string" && user.username !== req.user?.name);

    let results = users;
    if (searchTerm)
    {
        const normalizedSearchTerm = searchTerm.toLocaleLowerCase();
        results = users.filter((user) =>
            user.username.toLocaleLowerCase().includes(normalizedSearchTerm)
            || user.displayName.toLocaleLowerCase().includes(normalizedSearchTerm)
        );
    }
    else
    {
        for (let index = results.length - 1; index > 0; index--)
        {
            const swapIndex = Math.floor(Math.random() * (index + 1));
            [results[index], results[swapIndex]] = [results[swapIndex], results[index]];
        }
        results = results.slice(0, 3);
    }

    return res.render("search.ejs", {
        title: "Search Users",
        user: req.user,
        searchTerm,
        users: results
    });
});

router.get("/posts/feed", checkUser, async (req, res, next) => {
    const {cursorTime, cursorId} = req.query; // 
    let cursor = null;

    if (cursorTime !== undefined || cursorId !== undefined)
    {
        const createdAt = Number(cursorTime);
        if (typeof cursorTime !== "string" || !Number.isFinite(createdAt)
            || typeof cursorId !== "string" || !cursorId)
        {
            return res.status(400).json({error: "Invalid feed cursor."});
        }

        cursor = {createdAt, id: cursorId};
    }

    const [page, followingUsernames] = await Promise.all([
        getFeedPage(cursor),
        getFollowingUsernames(req.user)
    ]);

    if (page.posts.length === 0)
    {
        return res.json({html: "", hasMore: false, nextCursor: null});
    }

    res.render("partials/feedPosts.ejs", {
        posts: page.posts,
        user: req.user,
        followingUsernames,
        layout: false
    }, (error, html) => {
        if (error)
        {
            return next(error);
        }

        return res.json({
            html,
            hasMore: page.hasMore,
            nextCursor: page.nextCursor
        });
    });
});

router.post("/posts/:postId/vote", checkUser, async (req, res) => {

    if (!req.user || !req.user.name)
    {
        return res.status(401).json({error: "You must be logged in to vote."});
    }

    const vote = req.body.vote;

    if (vote !== "like" && vote !== "dislike")
    {
        return res.status(400).json({error: "Vote must be like or dislike."});
    }

    const firestore = getFirestore(db);
    const postRef = doc(firestore, "posts", req.params.postId);
    const username = req.user.name;

    const result = await runTransaction(firestore, async (transaction) => {
        const postSnapshot = await transaction.get(postRef);

        if (!postSnapshot.exists())
        {
            return {notFound: true};
        }

        const postData = postSnapshot.data();

        if (!postData.afterUrl || postData.createdAt == null)
        {
            return {notFound: true};
        }

        let likedBy = Array.isArray(postData.likedBy) ? postData.likedBy : [];
        let dislikedBy = Array.isArray(postData.dislikedBy) ? postData.dislikedBy : [];
        let likes = Number.isFinite(Number(postData.likes)) ? Number(postData.likes) : 0;
        let dislikes = Number.isFinite(Number(postData.dislikes)) ? Number(postData.dislikes) : 0;
        const alreadyLiked = likedBy.includes(username);
        const alreadyDisliked = dislikedBy.includes(username);

        if (vote === "like")
        {
            if (alreadyLiked)
            {
                likedBy = likedBy.filter((voter) => voter !== username);
                likes = Math.max(0, likes - 1);
            }
            else
            {
                if (alreadyDisliked)
                {
                    dislikedBy = dislikedBy.filter((voter) => voter !== username);
                    dislikes = Math.max(0, dislikes - 1);
                }

                likedBy = [...likedBy, username];
                likes += 1;
            }
        }
        else if (alreadyDisliked)
        {
            dislikedBy = dislikedBy.filter((voter) => voter !== username);
            dislikes = Math.max(0, dislikes - 1);
        }
        else
        {
            if (alreadyLiked)
            {
                likedBy = likedBy.filter((voter) => voter !== username);
                likes = Math.max(0, likes - 1);
            }

            dislikedBy = [...dislikedBy, username];
            dislikes += 1;
        }

        transaction.update(postRef, {likes, dislikes, likedBy, dislikedBy});

        return {
            likes,
            dislikes,
            liked: likedBy.includes(username),
            disliked: dislikedBy.includes(username)
        };
    });

    if (result.notFound)
    {
        return res.status(404).json({error: "Post not found."});
    }

    return res.json(result);
});

router.delete("/posts/:postId", checkUser, async (req, res) => {
    if (!req.user || !req.user.name)
    {
        return res.status(401).json({error: "You must be logged in to delete a post."});
    }

    const postId = req.params.postId;
    if (!postId || postId.includes("/"))
    {
        return res.status(400).json({error: "Invalid post ID."});
    }

    const firestore = getFirestore(db);
    const postRef = doc(firestore, "posts", postId);
    const result = await runTransaction(firestore, async (transaction) => {
        const postSnapshot = await transaction.get(postRef);

        if (!postSnapshot.exists())
        {
            return {notFound: true};
        }

        const authorId = postSnapshot.data().authorId;
        if (authorId !== req.user.name)
        {
            return {forbidden: true};
        }

        transaction.delete(postRef);
        return {deleted: true, authorId};
    });

    if (result.notFound)
    {
        return res.status(404).json({error: "Post not found."});
    }

    if (result.forbidden)
    {
        return res.status(403).json({error: "You can only delete your own posts."});
    }

    await recalculateUserPostStats(firestore, result.authorId);
    return res.json({deleted: result.deleted});
});

router.post("/users/:username/follow", checkUser, async (req, res) => {
    if (!req.user || !req.user.name)
    {
        return res.status(401).json({error: "You must be logged in to follow users."});
    }

    const targetUsername = req.params.username;
    if (targetUsername === req.user.name)
    {
        return res.status(400).json({error: "You cannot follow yourself."});
    }

    const firestore = getFirestore(db);
    const targetUserDocs = await getDocs(
        query(collection(firestore, "users"), where("name", "==", targetUsername))
    );

    if (targetUserDocs.empty)
    {
        return res.status(404).json({error: "User not found."});
    }

    const followersCollection = collection(firestore, "followers");
    const [currentRelationDocs, targetRelationDocs] = await Promise.all([
        getDocs(query(followersCollection, where("username", "==", req.user.name))),
        getDocs(query(followersCollection, where("username", "==", targetUsername)))
    ]);
    const currentRelationRef = currentRelationDocs.docs[0]?.ref || doc(followersCollection);
    const targetRelationRef = targetRelationDocs.docs[0]?.ref || doc(followersCollection);

    const result = await runTransaction(firestore, async (transaction) => {
        const [currentRelation, targetRelation] = await Promise.all([
            transaction.get(currentRelationRef),
            transaction.get(targetRelationRef)
        ]);
        const currentData = currentRelation.exists() ? currentRelation.data() : {};
        const targetData = targetRelation.exists() ? targetRelation.data() : {};
        const following = Array.isArray(currentData.following) ? currentData.following : [];
        const followers = Array.isArray(targetData.followers) ? targetData.followers : [];
        const isFollowing = following.includes(targetUsername);

        transaction.set(currentRelationRef, {
            username: req.user.name,
            followers: Array.isArray(currentData.followers) ? currentData.followers : [],
            following: isFollowing
                ? following.filter((username) => username !== targetUsername)
                : [...following, targetUsername]
        }, {merge: true});
        transaction.set(targetRelationRef, {
            username: targetUsername,
            followers: isFollowing
                ? followers.filter((username) => username !== req.user.name)
                : followers.includes(req.user.name) ? followers : [...followers, req.user.name],
            following: Array.isArray(targetData.following) ? targetData.following : []
        }, {merge: true});

        return {following: !isFollowing};
    });

    return res.json(result);
});

router.get("/signup", (req, res) => {

    res.render("signup.ejs", { title: "Sign Up", user: null, message: "" });

});

router.post("/signup", async (req, res) => {

    const {name, displayName, password, confirmPassword} = req.body;

    if (typeof name !== "string" || /\s/.test(name) || name.length > 25) 
    // either not a string, has whitespace or length is more than 25 characters
    {
        return res.status(400).render("signup.ejs", 
            { title: "Sign Up", message: "Username must not contain spaces and must be 25 characters or fewer", 
                logoutButton: false, user: null });
    }

    if (password !== confirmPassword)
    {
        return res.status(400).render("signup.ejs", 
            { title: "Sign Up", message: "Passwords do not match", logoutButton: false, user: null });
    }

    const users = await getDocs(query(collection(getFirestore(db), "users"), where("name", "==", name)));

    if (!users.empty)
    {
        return res.status(400).render("signup.ejs", 
            { title: "Sign Up", message: "User already exists", logoutButton: false, user: null });
    }

    else 
    {
        const uid = await addDoc(collection(getFirestore(db), "users"), {name: name, displayName: displayName, 
                password: await bcrypt.hash(password, 12), followers: 0, posts: 0, averageScore: 0, highestScore: 0, description: ""});

        const userDocs = await getDocs(collection(getFirestore(db), "users"), where("name", "==", name));

        const follow = await addDoc(collection(getFirestore(db), "followers"), {username: name, followers: [], following: []});

        const token = jwt.sign({name: name, displayName: displayName, description: "", id: userDocs.docs[0].id}, process.env.SECRET_KEY, {expiresIn: "6h"});

        res.cookie("token", token, {
            httpOnly: true,
            sameSite: "strict",
            maxAge: SIX_HOURS_MS,
            secure: false // true in production
        });

        return res.status(302).redirect("/");
    }
});

router.get("/login", (req, res) => {

    res.render("login.ejs", { title: "Login", message: "", user: null });

});

router.post("/login", async (req, res) => {

    const {name, password} = req.body;

    const user = await getDocs(query(collection(getFirestore(db), "users"), where("name", "==", name)));

    if (user.empty)
    {
        return res.status(400).render("login.ejs", { title: "Login", message: "User not found", user: null });
    }

    const userData = user.docs[0].data();

    const passwordMatch = await bcrypt.compare(password, userData.password);

    if (userData && !passwordMatch)
    {
        return res.status(400).render("login.ejs", { title: "Login", message: "Password is incorrect", user: null });
    }

    // creating the jwt token and sending it to the client as a cookie

    const rememberLogin = req.body.rememberLogin === "true";
    const tokenDuration = rememberLogin ? "30d" : "6h";
    const cookieDuration = rememberLogin ? ONE_MONTH_MS : SIX_HOURS_MS;
    const token = jwt.sign({name: userData.name, 
        displayName: userData.displayName, description: userData.description, id: user.docs[0].id}, process.env.SECRET_KEY, {expiresIn: tokenDuration});

    res.cookie("token", token, {
        httpOnly: true,
        maxAge: cookieDuration,
        secure: false, // true in production
        sameSite: 'strict'
    });
    return res.redirect("/");
    
});

router.get("/about", checkUser, (req, res) => {
    return res.render("about.ejs", {title: "About The Social Cleaners", user: req.user});
});

module.exports = router;
