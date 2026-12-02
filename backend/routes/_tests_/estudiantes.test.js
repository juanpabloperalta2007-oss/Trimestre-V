import request from 'supertest';
import express from 'express';
import router from '../estudiantes.js';

jest.mock('../../db.js', () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
    getConnection: jest.fn(),
  },
}));

import pool from '../../db.js';

const app = express();
app.use(express.json());
app.use('/estudiantes', router);

describe('Pruebas de Caja Blanca - Estudiantes', () => {
  let mockConnection;

  beforeAll(() => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterAll(() => {
    console.error.mockRestore();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockConnection = {
      beginTransaction: jest.fn().mockResolvedValue(),
      query: jest.fn(),
      commit: jest.fn().mockResolvedValue(),
      rollback: jest.fn().mockResolvedValue(),
      release: jest.fn(),
    };
    pool.getConnection.mockResolvedValue(mockConnection);
  });

  // --- GET / ---

  test('GET / sin búsqueda debe retornar lista paginada con valores por defecto', async () => {
    pool.query
      .mockResolvedValueOnce([
        [
          {
            id_estudiante: 1,
            id_persona: 10,
            codigo_lista: 1,
            estado: 'Activo',
            primer_nombre: 'Andrés',
            segundo_nombre: null,
            primer_apellido: 'Casitas',
            segundo_apellido: null,
            numero_documento: '1023373321',
          },
        ],
      ])
      .mockResolvedValueOnce([[{ total: 25 }]]);

    const res = await request(app).get('/estudiantes');

    expect(res.statusCode).toBe(200);
    expect(res.body.estudiantes).toHaveLength(1);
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

  test('GET / con búsqueda y paginación debe construir WHERE y calcular páginas', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ total: 12 }]]);

    const res = await request(app).get('/estudiantes?page=2&limit=5&search=Casitas');

    expect(res.statusCode).toBe(200);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE p.primer_nombre LIKE ?');
    expect(pool.query.mock.calls[0][1]).toEqual([
      '%Casitas%',
      '%Casitas%',
      '%Casitas%',
      '%Casitas%',
      5,
      5,
    ]);
    expect(res.body.pagination.currentPage).toBe(2);
    expect(res.body.pagination.hasPrevPage).toBe(true);
    expect(res.body.pagination.hasNextPage).toBe(true);
  });

  // --- GET /:id ---

  test('GET /:id debe retornar 404 si el estudiante no existe', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app).get('/estudiantes/999');

    expect(res.statusCode).toBe(404);
    expect(res.body.mensaje).toBe('Estudiante no encontrado');
  });

  test('GET /:id debe retornar el estudiante si existe', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_estudiante: 1,
          primer_nombre: 'Andrés',
          primer_apellido: 'Casitas',
          numero_documento: '1023373321',
        },
      ],
    ]);

    const res = await request(app).get('/estudiantes/1');

    expect(res.statusCode).toBe(200);
    expect(res.body.id_estudiante).toBe(1);
    expect(res.body.primer_nombre).toBe('Andrés');
  });

  // --- POST / ---

  test('POST / debe rechazar con 400 si faltan campos obligatorios', async () => {
    const res = await request(app)
      .post('/estudiantes')
      .send({ primer_nombre: 'Andrés' });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('Faltan campos obligatorios para completar la matrícula.');
    expect(mockConnection.beginTransaction).not.toHaveBeenCalled();
  });

  test('POST / debe matricular estudiante usando valores por defecto y hacer commit', async () => {
    mockConnection.query
      .mockResolvedValueOnce([{ insertId: 50 }])
      .mockResolvedValueOnce([{ insertId: 20 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .post('/estudiantes')
      .send({
        numero_documento: '1099887766',
        primer_nombre: 'Sofía',
        primer_apellido: 'López',
        id_curso: 3,
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.id_estudiante).toBe(20);
    expect(mockConnection.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mockConnection.query.mock.calls[0][1]).toEqual([
      'tarjeta identidad',
      '1099887766',
      'Sofía',
      null,
      'López',
      null,
    ]);
    expect(mockConnection.query.mock.calls[1][1]).toEqual([50, 1, 'Activo']);
    expect(mockConnection.query.mock.calls[2][1]).toEqual([20, 3, 2026]);
    expect(mockConnection.commit).toHaveBeenCalledTimes(1);
    expect(mockConnection.rollback).not.toHaveBeenCalled();
    expect(mockConnection.release).toHaveBeenCalledTimes(1);
  });

  test('POST / debe matricular estudiante con campos opcionales explícitos', async () => {
    mockConnection.query
      .mockResolvedValueOnce([{ insertId: 51 }])
      .mockResolvedValueOnce([{ insertId: 21 }])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .post('/estudiantes')
      .send({
        tipo_documento: 'cedula_ciudadania',
        numero_documento: '1088776655',
        primer_nombre: 'Mateo',
        segundo_nombre: 'José',
        primer_apellido: 'Ruiz',
        segundo_apellido: 'Gómez',
        codigo_lista: 7,
        id_curso: 4,
        estado: 'Activo',
      });

    expect(res.statusCode).toBe(201);
    expect(res.body.id_estudiante).toBe(21);
    expect(mockConnection.query.mock.calls[0][1]).toEqual([
      'cedula_ciudadania',
      '1088776655',
      'Mateo',
      'José',
      'Ruiz',
      'Gómez',
    ]);
    expect(mockConnection.query.mock.calls[1][1]).toEqual([51, 7, 'Activo']);
  });

  // --- PUT /:id ---

  test('PUT /:id debe retornar 404 si el estudiante no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app)
      .put('/estudiantes/999')
      .send({ codigo_lista: 2, estado: 'Activo' });

    expect(res.statusCode).toBe(404);
    expect(res.body.error).toBe('Estudiante no encontrado');
  });

  test('PUT /:id debe actualizar el estudiante exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .put('/estudiantes/1')
      .send({ codigo_lista: 4, estado: 'Inactivo' });

    expect(res.statusCode).toBe(200);
    expect(res.body.mensaje).toBe('Estudiante actualizado correctamente');
    expect(pool.query.mock.calls[0][1]).toEqual([4, 'Inactivo', '1']);
  });

  // --- DELETE /:id ---

  test('DELETE /:id debe retornar 404 si el estudiante no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).delete('/estudiantes/999');

    expect(res.statusCode).toBe(404);
    expect(res.body.error).toBe('Estudiante no encontrado');
  });

  test('DELETE /:id debe eliminar el estudiante exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).delete('/estudiantes/1');

    expect(res.statusCode).toBe(200);
    expect(res.body.mensaje).toBe('Estudiante eliminado exitosamente');
  });

  // --- MANEJO DE ERRORES DE BASE DE DATOS (CATCH) ---

  describe('Manejo de Errores de Base de Datos (Catch)', () => {
    test('GET / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockReset();
      pool.query.mockImplementation(() =>
        Promise.reject(new Error('Fallo de conexión'))
      );

      const res = await request(app).get('/estudiantes');

      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Fallo de conexión');
      pool.query.mockReset();
    });

    test('GET /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo'));

      const res = await request(app).get('/estudiantes/1');

      expect(res.statusCode).toBe(500);
    });

    test('POST / debe hacer rollback y release y retornar 500 si falla la transacción', async () => {
      mockConnection.query
        .mockResolvedValueOnce([{ insertId: 52 }])
        .mockRejectedValueOnce(new Error('Error al insertar estudiante'));

      const res = await request(app)
        .post('/estudiantes')
        .send({
          numero_documento: '1077665544',
          primer_nombre: 'Laura',
          primer_apellido: 'Pérez',
          id_curso: 2,
        });

      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Error al insertar estudiante');
      expect(mockConnection.rollback).toHaveBeenCalledTimes(1);
      expect(mockConnection.release).toHaveBeenCalledTimes(1);
    });

    test('PUT /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al actualizar'));

      const res = await request(app)
        .put('/estudiantes/1')
        .send({ codigo_lista: 1, estado: 'Activo' });

      expect(res.statusCode).toBe(500);
    });

    test('DELETE /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al eliminar'));

      const res = await request(app).delete('/estudiantes/1');

      expect(res.statusCode).toBe(500);
    });
  });
});