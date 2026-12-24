
const express = require('express');
const { z } = require('zod');
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');
const adminMiddleware = require('../middleware/admin');

const router = express.Router();

// проверка данных автора
const authorSchema = z.object({
  full_name: z.string().min(2, 'укажите имя автора').max(150),
  birth_year: z.number().int().min(1000).max(2100).nullable().optional(),
  country: z.string().max(100).nullable().optional()
});

// GET /api/authors - получить всех авторов
router.get('/', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT * FROM authors ORDER BY id'
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'ошибка при получении авторов' });
  }
});

// GET /api/authors/:id    - получить одного автора
router.get('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'некорректный ID автора' });
    }

    const result = await pool.query(
      'SELECT * FROM authors WHERE id = $1',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'автор не найден :(' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'ошибка при получении автора' });
  }
});

// GET /api/authors/:id/books -   книги конкретного автора
router.get('/:id/books', async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'некорректный ID автора' });
    }

    const author = await pool.query(
      'SELECT id FROM authors WHERE id = $1',
      [id]
    );

    if (author.rows.length === 0) {
      return res.status(404).json({ message: 'автор не найден' });
    }

    const result = await pool.query(
      `SELECT id, title, publication_year, genre, isbn,
              description, total_copies, available_copies
       FROM books
       WHERE author_id = $1
       ORDER BY title`,
      [id]
    );

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'ошибка при получении книг автора' });
  }
});

// POST /api/authors - добавить автора (только для админа!!)
router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const validation = authorSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: 'ошибка проверки данных',
        errors: validation.error.issues
      });
    }

    const { full_name, birth_year, country } = validation.data;

    const result = await pool.query(
      `INSERT INTO authors (full_name, birth_year, country)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [full_name, birth_year ?? null, country ?? null]
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'ошибка при добавлении автора' });
  }
});

// PUT /api/authors/:id -  изменить автора
router.put('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'некорректный ID автора' });
    }

    const validation = authorSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: 'ошибка проверки данных',
        errors: validation.error.issues
      });
    }

    const { full_name, birth_year, country } = validation.data;

    const result = await pool.query(
      `UPDATE authors
       SET full_name = $1, birth_year = $2, country = $3
       WHERE id = $4
       RETURNING *`,
      [full_name, birth_year ?? null, country ?? null, id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'автор не найден' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'ошибка при изменении автора' });
  }
});

// DELETE /api/authors/:id - удалить автора :( 
router.delete('/:id', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'некорректный ID автора' });
    }

    const result = await pool.query(
      'DELETE FROM authors WHERE id = $1 RETURNING id',
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'автор не найден' });
    }

    res.json({ message: 'автор успешно удалён' });
  } catch (error) {
    if (error.code === '23503') {
      return res.status(409).json({
        message: 'нельзя удалить автора, у которого есть книги!'
      });
    }

    console.error(error);
    res.status(500).json({ message: 'ошибка при удалении автора' });
  }
});

module.exports = router;
