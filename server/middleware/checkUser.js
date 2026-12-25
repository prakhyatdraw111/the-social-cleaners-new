const jwt = require("jsonwebtoken");

function checkUser(req, res, next)
{
    const token = req.cookies.token;

    if (!token)
    {
        req.user = null;

        next();
    }

    else
    {
        try
        {
            const decoded = jwt.verify(token, process.env.SECRET_KEY);

            req.user = decoded;
        }

        catch (error)
        {
            console.log("Error verifying token: ", error);

            res.clearCookie("token");

            req.user = null;
        }

        next();
    }
}

module.exports = {checkUser};