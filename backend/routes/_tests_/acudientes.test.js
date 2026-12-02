import request from 'supertest';
import express from 'express';
import router from '../acudientes.js';

jest.mock('../../db.js', () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
  },
}));

import pool from '../../db.js';

const app = express();
app.use(express.json());
app.use('/acudientes', router);

describe('Pruebas de Caja Blanca - Acudientes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // --- GET / ---

  test('GET / sin búsqueda debe retornar lista paginada por defecto', async () => {
    pool.query
      .mockResolvedValueOnce([
        [
          {
            id_acudiente: 1,
            id_persona: 10,
            direccion: 'Calle 10 # 20-30',
            primer_nombre: 'María',
            primer_apellido: 'Gómez',
            numero_documento: '1023373321',
            telefono: '3001234567',
            correo: 'maria@example.com',
          },
        ],
      ])
      .mockResolvedValueOnce([[{ total: 25 }]]);

    const res = await request(app).get('/acudientes');

    expect(res.statusCode).toBe(200);
    expect(res.body.acudientes).toHaveLength(1);
    expect(res.body.pagination).toEqual({
      currentPage: 1,
      totalPages: 3,
      totalItems: 25,
      limit: 10,
      hasNextPage: true,
      hasPrevPage: false,
    });
    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(pool.query.mock.calls[0][0]).not.toContain('WHERE');
  });

  test('GET / con búsqueda y paginación debe aplicar WHERE y calcular páginas', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 12 }]]);

    const res = await request(app).get('/acudientes?page=2&limit=5&search=Gómez');

    expect(res.statusCode).toBe(200);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE p.primer_nombre LIKE ?');
    expect(pool.query.mock.calls[0][1]).toEqual([
      '%Gómez%',
      '%Gómez%',
      '%Gómez%',
      5,
      5,
    ]);
    expect(res.body.pagination.currentPage).toBe(2);
    expect(res.body.pagination.hasPrevPage).toBe(true);
    expect(res.body.pagination.hasNextPage).toBe(true);
  });

  // --- GET /exist/:documento ---

  test('GET /exist/:documento debe retornar exists: false cuando no hay coincidencias', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app).get('/acudientes/exist/99999999');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ exists: false });
    expect(pool.query.mock.calls[0][1]).toEqual(['99999999']);
  });

  test('GET /exist/:documento debe retornar exists: true cuando existe el documento', async () => {
    pool.query.mockResolvedValueOnce([[{ 1: 1 }]]);

    const res = await request(app).get('/acudientes/exist/1023373321');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ exists: true });
    expect(pool.query.mock.calls[0][1]).toEqual(['1023373321']);
  });

  // --- GET /:id ---

  test('GET /:id debe retornar 404 si el acudiente no existe', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app).get('/acudientes/999');

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ mensaje: 'Acudiente no encontrado' });
  });

  test('GET /:id debe retornar los datos del acudiente si existe', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_acudiente: 1,
          id_persona: 10,
          direccion: 'Calle 10 # 20-30',
          primer_nombre: 'María',
          primer_apellido: 'Gómez',
          numero_documento: '1023373321',
          telefono: '3001234567',
          correo: 'maria@example.com',
        },
      ],
    ]);

    const res = await request(app).get('/acudientes/1');

    expect(res.statusCode).toBe(200);
    expect(res.body.id_acudiente).toBe(1);
    expect(res.body.primer_nombre).toBe('María');
  });

  // --- POST / ---

  test('POST / debe retornar 400 si falta id_persona', async () => {
    const res = await request(app)
      .post('/acudientes')
      .send({ direccion: 'Calle 1 # 2-3' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ error: 'El id_persona es obligatorio' });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('POST / debe retornar 400 si id_persona ya está registrado como acudiente', async () => {
    pool.query.mockResolvedValueOnce([[{ id_acudiente: 5 }]]);

    const res = await request(app)
      .post('/acudientes')
      .send({ id_persona: 10, direccion: 'Calle 1 # 2-3' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'Esta persona ya está registrada como acudiente',
    });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('POST / debe registrar acudiente con dirección null si no se envía', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 15 }]);

    const res = await request(app)
      .post('/acudientes')
      .send({ id_persona: 20 });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Acudiente registrado correctamente',
      id_acudiente: 15,
    });
    expect(pool.query.mock.calls[1][1]).toEqual([20, null]);
  });

  test('POST / debe registrar acudiente con dirección explícita', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 16 }]);

    const res = await request(app)
      .post('/acudientes')
      .send({ id_persona: 21, direccion: 'Av. Siempre Viva 742' });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({
      mensaje: 'Acudiente registrado correctamente',
      id_acudiente: 16,
    });
    expect(pool.query.mock.calls[1][1]).toEqual([21, 'Av. Siempre Viva 742']);
  });

  // --- PUT /:id ---

  test('PUT /:id debe retornar 404 si el acudiente no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app)
      .put('/acudientes/999')
      .send({ direccion: 'Nueva dirección' });

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Acudiente no encontrado' });
  });

  test('PUT /:id debe actualizar la dirección (o poner null si viene vacía)', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .put('/acudientes/1')
      .send({ direccion: '' });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Acudiente actualizado correctamente' });
    expect(pool.query.mock.calls[0][1]).toEqual([null, '1']);
  });

  // --- DELETE /:id ---

  test('DELETE /:id debe retornar 404 si el acudiente no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).delete('/acudientes/999');

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Acudiente no encontrado' });
  });

  test('DELETE /:id debe eliminar el acudiente exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).delete('/acudientes/1');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Acudiente eliminado exitosamente' });
  });

  // --- MANEJO DE ERRORES DE BASE DE DATOS (CATCH) ---

  describe('Manejo de Errores de Base de Datos (Catch)', () => {
    test('GET / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo de conexión'));

      const res = await request(app).get('/acudientes');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo de conexión' });
    });

    test('GET /exist/:documento debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al verificar documento'));

      const res = await request(app).get('/acudientes/exist/123456');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al verificar documento' });
    });

    test('GET /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al obtener acudiente'));

      const res = await request(app).get('/acudientes/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al obtener acudiente' });
    });

    test('POST / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al registrar acudiente'));

      const res = await request(app)
        .post('/acudientes')
        .send({ id_persona: 10, direccion: 'Calle 1' });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al registrar acudiente' });
    });

    test('PUT /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al actualizar acudiente'));

      const res = await request(app)
        .put('/acudientes/1')
        .send({ direccion: 'Calle 2' });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al actualizar acudiente' });
    });

    test('DELETE /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al eliminar acudiente'));

      const res = await request(app).delete('/acudientes/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al eliminar acudiente' });
    });
  });
});