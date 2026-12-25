const {
    collection,
    getDocs,
    query,
    updateDoc,
    where
} = require("firebase/firestore");

async function recalculateUserPostStats(firestore, username)
{
    const [userDocs, postDocs] = await Promise.all([
        getDocs(query(collection(firestore, "users"), where("name", "==", username))),
        getDocs(query(collection(firestore, "posts"), where("authorId", "==", username)))
    ]);

    const userDoc = userDocs.docs[0];
    if (!userDoc)
    {
        throw new Error(`Cannot recalculate post stats for missing user "${username}".`);
    }

    const posts = postDocs.docs
        .map((post) => post.data())
        .filter((post) => post.afterUrl && post.createdAt != null);
    const scores = posts
        .map((post) => post.score)
        .filter((score) => Number.isFinite(score));

    const highestScore = scores.reduce((highest, score) => Math.max(highest, score), 0);
    await updateDoc(userDoc.ref, {
        posts: posts.length,
        averageScore: scores.length
            ? scores.reduce((total, score) => total + score, 0) / scores.length
            : 0,
        highestScore
    });
}

module.exports = {recalculateUserPostStats};
