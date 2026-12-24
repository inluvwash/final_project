const express = require('express');
const { z } = require('zod');

const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');
const adminMiddleware = require('../middleware/admin');

const router = express.Router();

// проверяем данные новой книги 
const bookSchema = z.object({
    title: z.string().min(1, 'Введите название книги'),
    author_id: z.coerce.number().int().positive(),
    publication_year: z.coerce.number().int().min(1000).max(2100).nullable().optional(),
    genre: z.string().max(100).nullable().optional(),
    isbn: z.string().max(20).nullable().optional(),
    description: z.string().nullable().optional(),
    total_copies: z.coerce.number().int().positive(),
    available_copies: z.coerce.number().int().min(0)
}).refine(
    data => data.available_copies <= data.total_copies,
    {
        message: 'количество доступных книг не может превышать общее количество',
        path: ['available_copies']
    }
);

// список книг с поиском, фильтрацией и пагинацией 
router.get('/', async (req, res) => {
    try {
        const page = Math.max(Number(req.query.page) || 1, 1);
        const limit = Math.min(Math.max(Number(req.query.limit) || 5, 1), 50);
        const offset = (page - 1) * limit;

        const conditions = [];
        const values = [];

        // поиск по названию книги или имени автора
        if (req.query.q) {
            values.push(`%${req.query.q}%`);
            conditions.push(
                `(books.title ILIKE $${values.length}
                OR authors.full_name ILIKE $${values.length})`
            );
        }

        // фильтр по автору
        if (req.query.authorId) {
            values.push(Number(req.query.authorId));
            conditions.push(`books.author_id = $${values.length}`);
        }

        //  по жанру
        if (req.query.genre) {
            values.push(req.query.genre);
            conditions.push(`books.genre = $${values.length}`);
        }

        let where = '';

        if (conditions.length > 0) {
            where = 'WHERE ' + conditions.join(' AND ');
        }

        // считаем общее количество найденных книг
        const countResult = await pool.query(
            `SELECT COUNT(*)
             FROM books
             JOIN authors ON books.author_id = authors.id
             ${where}`,
            values
        );

        const total = Number(countResult.rows[0].count);

        //   получаем нужную страницу книг
        const booksResult = await pool.query(
            `SELECT
                books.id,
                books.title,
                books.publication_year,
                books.genre,
                books.isbn,
                books.description,
                books.total_copies,
                books.available_copies,
                books.author_id,
                authors.full_name AS author
             FROM books
             JOIN authors ON books.author_id = authors.id
             ${where}
             ORDER BY books.id
             LIMIT $${values.length + 1}
             OFFSET $${values.length + 2}`,
            [...values, limit, offset]
        );

        res.json({
            books: booksResult.rows,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit)
            }
        });

    } catch (error) {
        console.log('Ошибка получения книг:', error.message);

        res.status(500).json({
            message: 'Не удалось получить книги'
        });
    }
});

// Получение одной книги по ID.
router.get('/:id', async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                message: 'Некорректный номер книги'
            });
        }

        const result = await pool.query(
            `SELECT
                books.*,
                authors.full_name AS author
             FROM books
             JOIN authors ON books.author_id = authors.id
             WHERE books.id = $1`,
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'Книга не найдена'
            });
        }

        res.json(result.rows[0]);

    } catch (error) {
        console.log('Ошибка получения книги:', error.message);

        res.status(500).json({
            message: 'Ошибка сервера'
        });
    }
});

// добавление новой книги
// !!! только для админа !!!
router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const validation = bookSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                message: 'Проверьте данные книги',
                errors: validation.error.issues
            });
        }

        const {
            title,
            author_id,
            publication_year,
            genre,
            isbn,
            description,
            total_copies,
            available_copies
        } = validation.data;

        const result = await pool.query(
            `INSERT INTO books (
                title,
                author_id,
                publication_year,
                genre,
                isbn,
                description,
                total_copies,
                available_copies
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
            RETURNING *`,
            [
                title,
                author_id,
                publication_year ?? null,
                genre ?? null,
                isbn ?? null,
                description ?? null,
                total_copies,
                available_copies
            ]
        );

        res.status(201).json({
            message: 'Книга успешно добавлена',
            book: result.rows[0]
        });

    } catch (error) {
        console.log('Ошибка добавления книги:', error.message);

        if (error.code === '23503') {
            return res.status(400).json({
                message: 'Указанный автор не существует'
            });
        }

        if (error.code === '23505') {
            return res.status(409).json({
                message: 'Книга с таким ISBN уже существует'
            });
        }

        res.status(500).json({
            message: 'Не удалось добавить книгу'
        });
    }
});

// полное изменение книги
router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                message: 'Некорректный номер книги'
            });
        }

        const validation = bookSchema.safeParse(req.body);

        if (!validation.success) {
            return res.status(400).json({
                message: 'Проверьте данные книги',
                errors: validation.error.issues
            });
        }

        const data = validation.data;

        const result = await pool.query(
            `UPDATE books
             SET title = $1,
                 author_id = $2,
                 publication_year = $3,
                 genre = $4,
                 isbn = $5,
                 description = $6,
                 total_copies = $7,
                 available_copies = $8
             WHERE id = $9
             RETURNING *`,
            [
                data.title,
                data.author_id,
                data.publication_year ?? null,
                data.genre ?? null,
                data.isbn ?? null,
                data.description ?? null,
                data.total_copies,
                data.available_copies,
                id
            ]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'Книга не найдена'
            });
        }

        res.json({
            message: 'Информация о книге обновлена',
            book: result.rows[0]
        });

    } catch (error) {
        console.log('Ошибка изменения книги:', error.message);

        if (error.code === '23503') {
            return res.status(400).json({
                message: 'Указанный автор не существует'
            });
        }

        if (error.code === '23505') {
            return res.status(409).json({
                message: 'Такой ISBN уже используется'
            });
        }

        res.status(500).json({
            message: 'Не удалось изменить книгу'
        });
    }
});

// частичное изменение книги
router.patch('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                message: 'Некорректный номер книги'
            });
        }

        const patchSchema = bookSchema.partial();
        const validation = patchSchema.safeParse(req.body);

        if (!validation.success || Object.keys(req.body).length === 0) {
            return res.status(400).json({
                message: 'Передайте хотя бы одно корректное поле',
                errors: validation.success ? [] : validation.error.issues
            });
        }

        // Получаем текущую книгу.
        const currentResult = await pool.query(
            'SELECT * FROM books WHERE id = $1',
            [id]
        );

        if (currentResult.rows.length === 0) {
            return res.status(404).json({
                message: 'Книга не найдена'
            });
        }

        // объединяем старые данные с новыми
        const currentBook = currentResult.rows[0];
        const data = { ...currentBook, ...validation.data };

        if (data.available_copies > data.total_copies) {
            return res.status(400).json({
                message: 'Доступных экземпляров не может быть больше общего количества'
            });
        }

        const result = await pool.query(
            `UPDATE books
             SET title = $1,
                 author_id = $2,
                 publication_year = $3,
                 genre = $4,
                 isbn = $5,
                 description = $6,
                 total_copies = $7,
                 available_copies = $8
             WHERE id = $9
             RETURNING *`,
            [
                data.title,
                data.author_id,
                data.publication_year,
                data.genre,
                data.isbn,
                data.description,
                data.total_copies,
                data.available_copies,
                id
            ]
        );

        res.json({
            message: 'Книга успешно изменена',
            book: result.rows[0]
        });

    } catch (error) {
        console.log('Ошибка изменения книги:', error.message);

        if (error.code === '23503') {
            return res.status(400).json({
                message: 'Указанный автор не существует'
            });
        }

        if (error.code === '23505') {
            return res.status(409).json({
                message: 'Такой ISBN уже используется'
            });
        }

        res.status(500).json({
            message: 'Не удалось изменить книгу'
        });
    }
});

// удаление книги.
// !!!!!!только для админа!!!!!
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({
                message: 'Некорректный номер книги'
            });
        }

        const result = await pool.query(
            'DELETE FROM books WHERE id = $1 RETURNING id, title',
            [id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'Книга не найдена'
            });
        }

        res.json({
            message: 'Книга успешно удалена',
            book: result.rows[0]
        });

    } catch (error) {
        console.log('Ошибка удаления книги:', error.message);

        if (error.code === '23503') {
            return res.status(409).json({
                message: 'Нельзя удалить книгу: с ней связаны записи о выдаче'
            });
        }

        res.status(500).json({
            message: 'Не удалось удалить книгу'
        });
    }
});

module.exports = router;