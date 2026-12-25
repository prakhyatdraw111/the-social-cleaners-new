const express = require("express");

const multer = require("multer");
const path = require("path");

const router = express.Router();

const {Groq} = require("groq-sdk");

const {checkUser} = require("../middleware/checkUser");

const {doc, getFirestore, getDocs, query, collection, where, addDoc, getDoc} = require("firebase/firestore");

const {db} = require("../config/connectDB");
const {recalculateUserPostStats} = require("./postStats");
 
const upload = multer({ storage: multer.memoryStorage() });

const groq = new Groq({ apiKey: process.env.IMAGE_DISPLAY_KEY });

//----

const {Storage} = require("megajs");

//----

async function uploadLinksBatch(userDoc, beforeLink, afterLink, score, description, remarks)
{
    const userDataSnapshot = await getDoc(userDoc);
    const userData = userDataSnapshot.data();
    if (!userData)
    {
        throw new Error("Cannot create a post for a missing user.");
    }

    console.log(description, remarks);

    await addDoc(collection(getFirestore(db), "posts"), 
        {
            beforeUrl: beforeLink,
            afterUrl: afterLink,
            createdAt: Date.now(),
            score: score,
            authorId: userData.name,
            likes: 0,
            dislikes: 0,
            description: description,
            aiRemarks: remarks                            
        });

    await recalculateUserPostStats(getFirestore(db), userData.name);
}

async function uploadImageToStorage(beforeImg, afterImg, userId, score, description, remarks)
{
    console.log("user id", userId);
    console.log("score: ", score);

    const userDataDocs = await getDocs(
            query(collection(getFirestore(db), "users"), where("name", "==", userId))
    );

    const userDoc = doc(getFirestore(db), "users", userDataDocs.docs[0].id);

    const storage = await new Storage({
        email: "prakhyatdr@gmail.com",
        password: process.env.DB_PASSWORD
    }).ready;

    const uploadedFile = await storage.upload({
        name: afterImg.originalname,
        size: afterImg.size
    }, afterImg.buffer).complete;

    const link = await uploadedFile.link();

    console.log("link: ", link);

    if (beforeImg)
    {
        const uploadedFileBefore = await storage.upload({
            name: beforeImg.originalname,
            size: beforeImg.size
        }, beforeImg.buffer).complete;

        const beforeLink = await uploadedFileBefore.link();

        console.log("Before link: ", beforeLink);

        await uploadLinksBatch(userDoc, beforeLink, link, score, description, remarks);
    }

    else
    {
        await uploadLinksBatch(userDoc, "", link, score, description, remarks);
    }
}

router.get("/upload", checkUser, (req, res) => {

    if (!req.user)
    {
        return res.redirect("/login");
    }

    return res.render("uploadImage.ejs", {title: "Upload Image", user: req.user});

});

router.get("/verify", checkUser, (req, res) => {

    if (!req.user)
    {
        return res.redirect("/login");
    }

    return res.redirect("/post/upload");

});

router.post("/verify", 
    checkUser, 
    upload.fields(
        [
            {name: "imgBefore", maxCount: 1},
            {name: "img", maxCount: 1}
        ]
    ), 
    async (req, res) => {

    if (!req.user)
    {
        return res.redirect("/login");
    }

    if (!req.files.img)
    {
        return res.status(400).send("No file uploaded").redirect("/post/upload");
    }

    const base64ImageBefore = req.files.imgBefore?.[0]?.buffer?.toString("base64");

    const mimeTypeBefore = req.files.imgBefore?.[0]?.buffer?.mimetype;

    const base64Image = req.files.img?.[0]?.buffer.toString("base64");

    const mimeType = req.files.img?.[0]?.mimetype;

    let response = 0;

    if (!base64ImageBefore)
    {
        response = await groq.chat.completions.create({

            model: "qwen/qwen3.8-27b",

            messages: [{
                role: "user",
                content: [
                    {type: "text", 
                        text: `
                        Verify if this image is related to a clean/dirty house, small neighbourhood (not too big), small/medium sized building etc. 
                        If verified, rate/evaluate how clean this image is. Score out of 100
                        And also mention improvements to the cleanliness of the place.
                        ---
                        User's description:
                        ${req.body.desc}
                        ----
                        Your response - respond ONLY with valid JSON matching this exact schema: 
                        ---begin---
                        {
                            "verified": true,
                            "score": 100,
                            "remarks": "(your remarks)"
                        }
                        ---end---
                        `},
                    {type: "image_url", image_url: {url: `data:${mimeType};base64,${base64Image}`}}
                ]
            }]

        });
    }

    else
    {
        response = await groq.chat.completions.create({

            model: "qwen/qwen3.8-27b",

            messages: [{
                role: "user",
                content: [
                    {type: "text", 
                        text: `
                        Verify if these images are related to a clean/dirty house, small neighbourhood (not too big), small/medium sized building etc. 
                        If verified, rate/evaluate how clean this image is. Score out of 100
                        And also mention improvements to the cleanliness of the place.
                        Compare both the images and give the remarks.
                        ---
                        User's description:
                        ${req.body.desc}
                        ----
                        Your response - respond ONLY with valid JSON matching this exact schema: 
                        ---begin---
                        {
                            "verified": true,
                            "score": 100,
                            "remarks": "(your remarks)"
                        }
                        ---end---
                        `},
                    {type: "image_url", image_url: {url: `data:${mimeTypeBefore};base64,${base64ImageBefore}`}},
                    {type: "image_url", image_url: {url: `data:${mimeType};base64,${base64Image}`}}
                ]
            }]

        });
    }

    const resp = response.choices[0]?.message?.content.replaceAll("`", "").replace("json", "");

    const respParsed = JSON.parse(resp || "{}");

    if (respParsed.verified)
    {
        await uploadImageToStorage(req.files?.imgBefore?.[0], req.files?.img?.[0], 
            req.user.name, respParsed.score, req.body.desc, respParsed.remarks);
    }
    
    return res.render("verify.ejs", 
        {title: "Upload Image", user: req.user, contents: req.body, 
        base64Image: base64Image, mimeType: mimeType, 
        base64ImageBefore: base64ImageBefore, mimeTypeBefore: mimeTypeBefore,
        respParsed: respParsed});

});

router.get("/posting", checkUser, (req, res) => {

    if (!req.user)
    {
        return res.redirect("/login");
    }

    return res.redirect("/profile");

});


router.post("/posting", checkUser, async (req, res) => {

    if (!req.user)
    {
        return res.redirect("/login");
    }

    return res.redirect("/profile");

});

module.exports = router;