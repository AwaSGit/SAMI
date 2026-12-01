function authorizeRoles(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        message: "Authentification obligatoire",
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: "Accès interdit : permissions insuffisantes",
      });
    }

    next();
  };
}

module.exports = authorizeRoles;