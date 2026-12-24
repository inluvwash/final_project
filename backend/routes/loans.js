
const express = require('express');
const { z } = require('zod');
const pool = require('../config/db');
const authMiddleware = require('../middleware/auth');
const adminMiddleware = require('../middleware/admin');

const router = express.Router();

// Проверяем данные для оформления выдачи
const loanSchema = z.object({
  user_id: z.number().int().positive(),
  book_id: z.number().int().positive(),
  due_date: z.string().regex(
    /^\d{4}-\d{2}-\d{2}$/,
    'Дата должна быть в формате ГГГГ-ММ-ДД'
  )
});

// Обновляем просроченные выдачи
async function updateOverdueLoans() {
  await pool.query(`
    UPDATE loans
    SET status = 'overdue'
    WHERE status = 'active'
      AND due_date < CURRENT_DATE
      AND return_date IS NULL
  `);
}

// GET /api/loans — все выдачи (только администратор)
router.get('/', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    await updateOverdueLoans();

    const result = await pool.query(`
      SELECT
        loans.id,
        loans.user_id,
        users.name AS reader_name,
        loans.book_id,
        books.title AS book_title,
        loans.loan_date,
        loans.due_date,
        loans.return_date,
        loans.status
      FROM loans
      JOIN users ON loans.user_id = users.id
      JOIN books ON loans.book_id = books.id
      ORDER BY loans.id DESC
    `);

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при получении выдач' });
  }
});

// GET /api/loans/my — выдачи текущего читателя
router.get('/my', authMiddleware, async (req, res) => {
  try {
    await updateOverdueLoans();

    const result = await pool.query(`
      SELECT
        loans.id,
        loans.book_id,
        books.title AS book_title,
        loans.loan_date,
        loans.due_date,
        loans.return_date,
        loans.status
      FROM loans
      JOIN books ON loans.book_id = books.id
      WHERE loans.user_id = $1
      ORDER BY loans.id DESC
    `, [req.user.id]);

    res.json(result.rows);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при получении ваших выдач' });
  }
});

// GET /api/loans/:id — одна выдача
router.get('/:id', authMiddleware, async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ message: 'Некорректный ID выдачи' });
    }

    await updateOverdueLoans();

    const result = await pool.query(`
      SELECT
        loans.id,
        loans.user_id,
        users.name AS reader_name,
        loans.book_id,
        books.title AS book_title,
        loans.loan_date,
        loans.due_date,
        loans.return_date,
        loans.status
      FROM loans
      JOIN users ON loans.user_id = users.id
      JOIN books ON loans.book_id = books.id
      WHERE loans.id = $1
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'Выдача не найдена' });
    }

    const loan = result.rows[0];

    // Читатель может смотреть только свою выдачу
    if (req.user.role !== 'admin' && loan.user_id !== req.user.id) {
      return res.status(403).json({ message: 'Нет доступа к этой выдаче' });
    }

    res.json(loan);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Ошибка при получении выдачи' });
  }
});

// POST /api/loans — выдать книгу читателю (только администратор)
router.post('/', authMiddleware, adminMiddleware, async (req, res) => {
  const validation = loanSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      message: 'Проверьте данные выдачи',
      errors: validation.error.issues
    });
  }

  const { user_id, book_id, due_date } = validation.data;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Проверяем, существует ли читатель
    const user = await client.query(
      'SELECT id FROM users WHERE id = $1',
      [user_id]
    );

    if (user.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Читатель не найден' });
    }

    // Блокируем строку книги на время выдачи,
    // чтобы два запроса одновременно не выдали последний экземпляр
    const book = await client.query(
      'SELECT id, title, available_copies FROM books WHERE id = $1 FOR UPDATE',
      [book_id]
    );

    if (book.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Книга не найдена' });
    }

    if (book.rows[0].available_copies <= 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message: 'Нет доступных экземпляров этой книги'
      });
    }

    // Создаём запись о выдаче
    const loan = await client.query(
      `INSERT INTO loans (user_id, book_id, due_date, status)
       VALUES ($1, $2, $3, 'active')
       RETURNING *`,
      [user_id, book_id, due_date]
    );

    // Уменьшаем количество доступных экземпляров
    await client.query(
      `UPDATE books
       SET available_copies = available_copies - 1
       WHERE id = $1`,
      [book_id]
    );

    await client.query('COMMIT');

    res.status(201).json({
      message: 'Книга успешно выдана читателю',
      loan: loan.rows[0]
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);

    if (error.code === '23503') {
      return res.status(400).json({
        message: 'Указанный читатель или книга не существуют'
      });
    }

    if (error.code === '23514') {
      return res.status(400).json({
        message: 'Некорректные даты выдачи'
      });
    }

    res.status(500).json({ message: 'Ошибка при выдаче книги' });
  } finally {
    client.release();
  }
});

// PATCH /api/loans/:id/return — вернуть книгу
router.patch('/:id/return', authMiddleware, async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'Некорректный ID выдачи' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Блокируем запись выдачи, чтобы не оформить возврат дважды
    const loanResult = await client.query(
      'SELECT * FROM loans WHERE id = $1 FOR UPDATE',
      [id]
    );

    if (loanResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Выдача не найдена' });
    }

    const loan = loanResult.rows[0];

    // Вернуть свою книгу может читатель, любую — администратор
    if (req.user.role !== 'admin' && loan.user_id !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Нет доступа к этой выдаче' });
    }

    if (loan.status === 'returned' || loan.return_date !== null) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'Эта книга уже возвращена' });
    }

    // Записываем возврат
    const updatedLoan = await client.query(
      `UPDATE loans
       SET return_date = CURRENT_DATE,
           status = 'returned'
       WHERE id = $1
       RETURNING *`,
      [id]
    );

    // Возвращаем экземпляр в доступное количество
    await client.query(
      `UPDATE books
       SET available_copies = LEAST(total_copies, available_copies + 1)
       WHERE id = $1`,
      [loan.book_id]
    );

    await client.query('COMMIT');

    res.json({
      message: 'Книга успешно возвращена',
      loan: updatedLoan.rows[0]
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error(error);
    res.status(500).json({ message: 'Ошибка при возврате книги' });
  } finally {
    client.release();
  }
});

module.exports = router;
