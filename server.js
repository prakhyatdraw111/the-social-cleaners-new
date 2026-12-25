require("dotenv").config();

const express = require("express");
const path = require("node:path");
const routes = require("./server/routes/routes");
const imageUpload = require("./server/routes/imgUpload");
const profileRoutes = require("./server/routes/profileRoutes");
const {checkUser} = require("./server/middleware/checkUser");

const app = express();
const port = process.env.PORT || 3000;        

app.set("view engine", "ejs");

app.use(require("express-ejs-layouts"));

app.set("layout", "layouts/main.ejs");

app.use(express.json());

app.use(express.urlencoded({ extended: true }));

app.use(require("cookie-parser")());

app.use(express.static(path.join(__dirname, "public")));

app.use("/uploads", express.static("uploads"));

app.use(checkUser);

app.use("/", routes);

app.use("/post/", imageUpload);

app.use("/profile/", profileRoutes);

app.use((req, res) => {
    res.status(404).render("404.ejs", {
        title: "Page Not Found",
        user: req.user
    });
});

app.listen(port, () => {
    console.log(`Server is running at http://localhost:${port}`);
});
