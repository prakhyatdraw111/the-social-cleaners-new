const express = require("express");

const {checkUser} = require("../middleware/checkUser");

const {updateDoc, collection, getFirestore, query, getDocs, where, doc} = require("firebase/firestore");

const {db} = require("../config/connectDB");

const router = express.Router();

const bcrypt = require("bcrypt");

router.get("/", checkUser, async (req, res) => {

    if (!req.user) return res.redirect("/login");

    const userDataDocs = await getDocs(
        query(collection(getFirestore(db), "users"), where("name", "==", req.user.name))
    );

    const userData = userDataDocs.docs[0].data();

    const firestore = getFirestore(db);
    const [postsDocs, followerDocs] = await Promise.all([
        getDocs(query(collection(firestore, "posts"), where("authorId", "==", req.user.name))),
        getDocs(query(collection(firestore, "followers"), where("username", "==", req.user.name)))
    ]);
    const followers = followerDocs.docs[0]?.data().followers;
    const followerCount = Array.isArray(followers) ? followers.length : 0;
    
    const posts = postsDocs.docs
        .filter((post) => {
            const postData = post.data();
            return postData.afterUrl && postData.createdAt != null;
        })
        .sort((a, b) => Number(b.data().createdAt) - Number(a.data().createdAt));

    console.log(`${req.user.name}'s posts: ${posts}`);

    res.render("profile.ejs", { title: "Profile", user: userData, posts: posts, followerCount });

});

router.get("/settings/edit", checkUser, async (req, res) => {

    if (!req.user) return res.redirect("/login");

    const userDataDocs = await getDocs(
        query(collection(getFirestore(db), "users"), where("name", "==", req.user.name))
    );

    const userData = userDataDocs.docs[0].data();

    res.render("settings.ejs", {
        title: "Settings",
        user: userData,
        settingsMessage: "",
        settingsInstruction: "",
        scrollY: 0
    });

});

router.post("/settings/edit", checkUser, async (req, res) => {

    if (!req.user) return res.redirect("/login");

    const instruction = req.body.instruction;

    const user = doc(getFirestore(db), "users", req.user.id);

    const userDataDocs = await getDocs(
        query(collection(getFirestore(db), "users"), where("name", "==", req.user.name))
    );

    const userData = userDataDocs.docs[0].data();
    const parsedScrollY = Number.parseInt(req.body.scrollY, 10);
    const scrollY = Number.isFinite(parsedScrollY) ? Math.max(0, parsedScrollY) : 0;
    let settingsMessage = "";

    if (instruction === "logout")
    {
        res.clearCookie("token", {httpOnly: true,
            secure: true,
            sameSite: 'none',
            path: '/'
        });

        return res.redirect("/");
    }
    
    else if (instruction === "changeDispName")
    {
        await updateDoc(user, {displayName: req.body.nameChange});
        userData.displayName = req.body.nameChange;
        settingsMessage = "Display name changed successfully";
    }

    else if (instruction == "changeDesc")
    {
        await updateDoc(user, {description: req.body.desc});
        userData.description = req.body.desc;
        settingsMessage = "Description changed successfully";
    }

    else if (instruction == "changePassword")
    {
        const comparision = await bcrypt.compare(req.body.originalPassword, userData.password);

        if (!comparision)
        {
            return res.render("settings.ejs", {
                title: "Settings",
                user: userData,
                settingsMessage: "Incorrect password",
                settingsInstruction: instruction,
                scrollY
            });
        }

        if (req.body.newPassword !== req.body.confirmPassword)
        {
            return res.render("settings.ejs", {
                title: "Settings",
                user: userData,
                settingsMessage: "New passwords do not match",
                settingsInstruction: instruction,
                scrollY
            });
        }

        const encryptedPassword = await bcrypt.hash(req.body.newPassword, 12);

        await updateDoc(user, {password: encryptedPassword});  
        settingsMessage = "Password changed successfully";
    }

    return res.render("settings.ejs", {
        title: "Settings",
        user: userData,
        settingsMessage,
        settingsInstruction: instruction,
        scrollY
    });
});

router.get("/following", checkUser, async (req, res) => {
    if (!req.user) return res.redirect("/login");

    const followingDocs = await getDocs(
        query(collection(getFirestore(db), "followers"), where("username", "==", req.user.name))
    );
    const following = followingDocs.docs[0]?.data().following;
    const followingUsernames = Array.isArray(following)
        ? following.filter((username) => typeof username === "string")
        : [];

    return res.render("following.ejs", {
        title: "Accounts You Follow",
        user: req.user,
        followingUsernames
    });
});

router.get("/:username", checkUser, async (req, res) => {
    const profileDocs = await getDocs(
        query(collection(getFirestore(db), "users"), where("name", "==", req.params.username))
    );

    if (profileDocs.empty)
    {
        return res.status(404).render("404.ejs", {
            title: "Profile Not Found",
            user: req.user
        });
    }

    if (profileDocs.docs[0].data().name === req.user?.name)
    {
        return res.status(302).redirect("/profile");
    }

    const profileData = profileDocs.docs[0].data();
    const profile = {
        displayName: profileData.displayName || "",
        username: profileData.name,
        description: profileData.description || "",
        averageScore: profileData.averageScore,
        highestScore: profileData.highestScore
    };

    const firestore = getFirestore(db);
    const [postDocs, followerDocs] = await Promise.all([
        getDocs(query(collection(firestore, "posts"), where("authorId", "==", profile.username))),
        getDocs(query(collection(firestore, "followers"), where("username", "==", profile.username)))
    ]);
    const followers = followerDocs.docs[0]?.data().followers;
    const followerCount = Array.isArray(followers) ? followers.length : 0;
    const posts = postDocs.docs
        .filter((post) => {
            const postData = post.data();
            return postData.afterUrl && postData.createdAt != null;
        })
        .sort((a, b) => Number(b.data().createdAt) - Number(a.data().createdAt));
    let isFollowing = false;

    if (req.user?.name)
    {
        const currentRelationDocs = await getDocs(
            query(collection(getFirestore(db), "followers"), where("username", "==", req.user.name))
        );
        const following = currentRelationDocs.docs[0]?.data().following;
        isFollowing = Array.isArray(following) && following.includes(profile.username);
    }

    return res.render("publicProfile.ejs", {
        title: `${profile.displayName || profile.username}'s Profile`,
        user: req.user,
        profile,
        followerCount,
        isFollowing,
        posts
    });
});

module.exports = router;