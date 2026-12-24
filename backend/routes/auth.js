const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { z } = require('zod');

const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');

const router = express.Router();

// тут короче проверяем данные для регистрации
const registerSchema = z.object({
    name: z.string().min(2, 'имя должно содержать минимум 2 символа'),
    email: z.string().email('введите правильный email'),
    password: z.string().min(6, 'пароль должен содержать минимум 6 символов')
});

// проверяем данные для входа
const loginSchema = z.object({
    email: z.string().email('введите правильный email'),
    password: z.string().min(1, 'введите пароль')
});

// регистрация пользователя !
router.post('/register', async (req, res) => {
    try {
        const validation = registerSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                message: 'проверьте введённые данные',
                errors: validation.error.issues
            });
        }

        const { name, email, password } = validation.data;
        const normalizedEmail = email.toLowerCase();

        // проверяем, есть ли пользователь с таким email 
        const existingUser = await pool.query(
            'SELECT id FROM users WHERE email = $1',
            [normalizedEmail]
        );

        if (existingUser.rows.length > 0) {
            return res.status(409).json({
                message: 'пользователь с таким email уже существует'
            });
        }

        // превращаем пароль в хэш 
        const passwordHash = await bcrypt.hash(password, 10);

        // сохраняем нового пользователя в базе.
        const result = await pool.query(
            `INSERT INTO users (name, email, password_hash, role)
             VALUES ($1, $2, $3, $4)
             RETURNING id, name, email, role, created_at`,
            [name, normalizedEmail, passwordHash, 'user']
        );

        res.status(201).json({
            message: 'регистрация прошла успешно',
            user: result.rows[0]
        });

    } catch (error) {
        console.log('Ошибка регистрации:', error.message);

        res.status(500).json({
            message: 'ошибка сервера при регистрации'
        });
    }
});

// тут вход пользователя
router.post('/login', async (req, res) => {
    try {
        const validation = loginSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                message: 'проверьте введённые данные',
                errors: validation.error.issues
            });
        }

        const { email, password } = validation.data;
        const normalizedEmail = email.toLowerCase();

        // ищем пользователя по email
        const result = await pool.query(
            'SELECT * FROM users WHERE email = $1',
            [normalizedEmail]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'Неверный email или пароль'
            });
        }

        const user = result.rows[0];

        // сравниваем пароль с сохранённым хэшем
        const passwordIsCorrect = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordIsCorrect) {
            return res.status(401).json({
                message: 'неверный email или пароль'
            });
        }

        // !!! создаём JWT-токен !!!
        const token = jwt.sign(
            {
                id: user.id,
                role: user.role
            },
            process.env.JWT_SECRET,
            {
                expiresIn: '1d'
            }
        );

        res.json({
            message: 'вход выполнен успешно',
            token: token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        console.log('ошибка входа:', error.message);

        res.status(500).json({
            message: 'ошибка сервера при входе'
        });
    }
});

// получение информации о текущем пользователе 
router.get('/me', authMiddleware, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT id, name, email, role, created_at
             FROM users
             WHERE id = $1`,
            [req.user.id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'Пользователь не найден'
            });
        }

        res.json(result.rows[0]);

    } catch (error) {
        console.log('Ошибка получения пользователя:', error.message);

        res.status(500).json({
            message: 'Ошибка сервера'
        });
    }
});

module.exports = router;