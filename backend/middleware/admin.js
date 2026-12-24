// Проверяем, является ли пользователь администратором.
function adminMiddleware(req, res, next) {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({
            message: 'У вас нет прав для этого действия'
        });
    }

    next();
}

module.exports = adminMiddleware;