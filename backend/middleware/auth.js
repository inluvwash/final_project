const jwt = require('jsonwebtoken');

// проверка . авторизован ли пользователь
function authMiddleware(req, res, next) {
    const authorization = req.headers.authorization;

    if (!authorization) {
        return res.status(401).json({
            message: 'Необходимо войти в аккаунт'
        });
    }

    // получаем токен из заголовка Authorization!
    const token = authorization.split(' ')[1];

    if (!token) {
        return res.status(401).json({
            message: 'Токен не найден'
        });
    }

    try {
        // проверяем токен!!!!!
        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        // запоминаем  пользователя для следующих обработчиков
        req.user = decoded;

        next();

    } catch (error) {
        return res.status(401).json({
            message: 'Токен недействителен или устарел'
        });
    }
}

module.exports = authMiddleware;