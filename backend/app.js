const booksRoutes = require('./routes/books');
const authRoutes = require('./routes/auth');
const authorsRoutes = require('./routes/authors');
const loansRoutes = require('./routes/loans');
const express = require('express');
const pool = require('./config/db');


const app = express();

// Разрешаем серверу принимать JSON.
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/books', booksRoutes);
app.use('/api/authors', authorsRoutes);
app.use('/api/loans', loansRoutes);

// Главная страница сервера.
app.get('/', (req, res) => {
    res.send('Добро пожаловать в API библиотеки!');
});

// Проверка работы сервера.
app.get('/api/health', (req, res) => {
    res.json({
        message: 'Сервер библиотеки работает!'
    });
});


// Если адрес не найден.
app.use((req, res) => {
    res.status(404).json({
        message: 'Такого адреса не существует'
    });
});

// Запускаем сервер.
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Сервер запущен: http://localhost:${PORT}`);
});