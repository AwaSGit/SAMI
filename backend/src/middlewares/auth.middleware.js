const jwt = require("jsonwebtoken");
const prisma = require("../prisma");

function sessionCookie(req) {
  const name = process.env.NODE_ENV === "production" ? "__Host-sami" : "sami";
  const prefix = `${name}=`;
  const entry = (req.headers.cookie || "")
    .split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(prefix));

  return entry ? entry.slice(prefix.length) : "";
}

async function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith("Bearer ")
    ? authHeader.slice("Bearer ".length)
    : sessionCookie(req);

  if (!token) {
    return res.status(401).json({
      message: "Token manquant ou invalide",
    });
  }

  let decoded;
  try {
    decoded = jwt.verify(
      token,
      process.env.JWT_SECRET,
      { algorithms: ["HS256"] }
    );
  } catch (error) {
    return res.status(401).json({
      message: "Token invalide ou expiré",
    });
  }

  if (decoded.jti) {
    try {
      const session = await prisma.auth_sessions.findUnique({
        where: { jti: decoded.jti },
        select: { expires_at: true, revoked_at: true },
      });

      if (!session || session.revoked_at || session.expires_at <= new Date()) {
        return res.status(401).json({
          message: "Session révoquée ou expirée",
        });
      }
    } catch (error) {
      console.error("Erreur de vérification de session :", error.message);
      return res.status(503).json({
        message: "Vérification de session indisponible",
      });
    }
  }

  req.user = decoded;
  return next();
}

module.exports = authenticateToken;
module.exports.sessionCookie = sessionCookie;