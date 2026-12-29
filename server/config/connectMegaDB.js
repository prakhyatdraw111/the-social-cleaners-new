const { Storage } = require("megajs");

let storagePromise;

async function connectMegaDB()
{
    if (!process.env.DB_PASSWORD)
    {
        throw new Error("DB_PASSWORD is required to connect to MEGA.");
    }

    if (!storagePromise)
    {
        storagePromise = new Storage({
            email: process.env.MEGA_EMAIL || "prakhyatdr@gmail.com",
            password: process.env.DB_PASSWORD
        }).ready;
    }

    try
    {
        return await storagePromise;
    }
    catch (error)
    {
        storagePromise = undefined;
        throw error;
    }
}

async function uploadFileToMega(file)
{
    if (!file || !Buffer.isBuffer(file.buffer))
    {
        throw new Error("A valid file buffer is required for MEGA upload.");
    }

    const storage = await connectMegaDB();
    const uploadedFile = await storage.upload({
        name: file.originalname,
        size: file.size
    }, file.buffer).complete;

    return uploadedFile.link();
}

module.exports = { connectMegaDB, uploadFileToMega };