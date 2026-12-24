const { Pool } = require('pg');
require('dotenv').config();

// Создаём подключение к PostgreSQL.
const pool = new Pool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD
});

// Проверяем подключение к базе.
pool.connect()
    .then(client => {
        console.log('Подключение к PostgreSQL успешно!');
        client.release();
    })
    .catch(error => {
        console.log('Ошибка подключения к базе данных:', error.message);
    });

module.exports = pool;