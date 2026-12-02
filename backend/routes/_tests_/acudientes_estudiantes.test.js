import request from 'supertest';
import express from 'express';
import router from '../acudientes_estudiantes.js';

jest.mock('../../db.js', () => ({
  __esModule: true,
  default: {
    query: jest.fn(),
  },
}));

import pool from '../../db.js';

const app = express();
app.use(express.json());
app.use('/acudientes-estudiantes', router);

describe('Pruebas de Caja Blanca - Acudientes Estudiantes', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // --- GET / ---

  test('GET / debe retornar todas las relaciones con nombres completos', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_acudiente: 1,
          id_estudiante: 10,
          parentesco: 'Madre',
          nombre_acudiente: 'María',
          apellido_acudiente: 'Gómez',
          nombre_estudiante: 'Andrés',
          apellido_estudiante: 'Casitas',
        },
      ],
    ]);

    const res = await request(app).get('/acudientes-estudiantes');

    expect(res.statusCode).toBe(200);
    expect(res.body.relaciones).toHaveLength(1);
    expect(res.body.relaciones[0].nombre_acudiente).toBe('María');
    expect(res.body.relaciones[0].nombre_estudiante).toBe('Andrés');
  });

  // --- POST / ---

  test('POST / debe retornar 400 si faltan id_acudiente o id_estudiante', async () => {
    const res = await request(app)
      .post('/acudientes-estudiantes')
      .send({ id_acudiente: 1 });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'id_acudiente e id_estudiante son obligatorios',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('POST / debe crear relación con parentesco por defecto "Acudiente"', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .post('/acudientes-estudiantes')
      .send({ id_acudiente: 2, id_estudiante: 15 });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ mensaje: 'Relación acudiente-estudiante creada' });
    expect(pool.query.mock.calls[0][1]).toEqual([2, 15, 'Acudiente']);
  });

  test('POST / debe crear relación con parentesco explícito', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .post('/acudientes-estudiantes')
      .send({ id_acudiente: 2, id_estudiante: 15, parentesco: 'Padre' });

    expect(res.statusCode).toBe(201);
    expect(res.body).toEqual({ mensaje: 'Relación acudiente-estudiante creada' });
    expect(pool.query.mock.calls[0][1]).toEqual([2, 15, 'Padre']);
  });

  // --- POST /vincular ---

  test('POST /vincular debe retornar 400 si faltan id_usuario o documento_estudiante', async () => {
    const res = await request(app)
      .post('/acudientes-estudiantes/vincular')
      .send({ id_usuario: 5 });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'El usuario y el documento del estudiante son obligatorios.',
    });
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('POST /vincular debe retornar 404 si el usuario no existe en personas', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app)
      .post('/acudientes-estudiantes/vincular')
      .send({ id_usuario: 999, documento_estudiante: '1023373321' });

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Usuario no encontrado.' });
  });

  test('POST /vincular debe retornar 404 si no se encuentra estudiante con el documento', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id_persona: 30, id_cargo: 4 }]])
      .mockResolvedValueOnce([[{ id_acudiente: 8 }]])
      .mockResolvedValueOnce([[]]);

    const res = await request(app)
      .post('/acudientes-estudiantes/vincular')
      .send({ id_usuario: 12, documento_estudiante: '00000000' });

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({
      error: 'No se encontró ningún estudiante con ese número de documento.',
    });
  });

  test('POST /vincular debe crear acudiente automáticamente si no existe y vincular estudiante', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id_persona: 31, id_cargo: 4 }]]) // personas
      .mockResolvedValueOnce([[]]) // acudientes no existe
      .mockResolvedValueOnce([{ insertId: 25 }]) // INSERT acudientes
      .mockResolvedValueOnce([
        [{ id_estudiante: 77, primer_nombre: 'Sofía', primer_apellido: 'López' }],
      ]) // estudiante
      .mockResolvedValueOnce([{ affectedRows: 1 }]); // INSERT acudientes_estudiantes

    const res = await request(app)
      .post('/acudientes-estudiantes/vincular')
      .send({
        id_usuario: 14,
        documento_estudiante: '1099887766',
      });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      mensaje: 'Estudiante vinculado exitosamente',
      estudiante: 'Sofía López',
    });
    expect(pool.query.mock.calls[2][1]).toEqual([31, 'Sin dirección']);
    expect(pool.query.mock.calls[4][1]).toEqual([25, 77, 'Acudiente']);
  });

  test('POST /vincular debe reutilizar acudiente existente y usar parentesco explícito', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id_persona: 32, id_cargo: 4 }]])
      .mockResolvedValueOnce([[{ id_acudiente: 9 }]])
      .mockResolvedValueOnce([
        [{ id_estudiante: 78, primer_nombre: 'Mateo', primer_apellido: 'Ruiz' }],
      ])
      .mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .post('/acudientes-estudiantes/vincular')
      .send({
        id_usuario: 15,
        documento_estudiante: '1088776655',
        parentesco: 'Abuelo',
      });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      mensaje: 'Estudiante vinculado exitosamente',
      estudiante: 'Mateo Ruiz',
    });
    expect(pool.query).toHaveBeenCalledTimes(4);
    expect(pool.query.mock.calls[3][1]).toEqual([9, 78, 'Abuelo']);
  });

  // --- GET /mis-estudiantes/:id_usuario ---

  test('GET /mis-estudiantes/:id_usuario debe retornar los estudiantes vinculados', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_estudiante: 77,
          primer_nombre: 'Sofía',
          segundo_nombre: null,
          primer_apellido: 'López',
          segundo_apellido: null,
          numero_documento: '1099887766',
          parentesco: 'Acudiente',
          nombre_curso: '601',
        },
      ],
    ]);

    const res = await request(app).get('/acudientes-estudiantes/mis-estudiantes/14');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nombre_curso).toBe('601');
    expect(pool.query.mock.calls[0][1]).toEqual(['14']);
  });

  // --- DELETE /:id_acudiente/:id_estudiante ---

  test('DELETE /:id_acudiente/:id_estudiante debe retornar 404 si la relación no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).delete('/acudientes-estudiantes/1/999');

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Relación no encontrada' });
  });

  test('DELETE /:id_acudiente/:id_estudiante debe eliminar la relación exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).delete('/acudientes-estudiantes/1/10');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Relación eliminada correctamente' });
    expect(pool.query.mock.calls[0][1]).toEqual(['1', '10']);
  });

  // --- MANEJO DE ERRORES DE BASE DE DATOS (CATCH) ---

  describe('Manejo de Errores de Base de Datos (Catch)', () => {
    test('GET / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al obtener relaciones'));

      const res = await request(app).get('/acudientes-estudiantes');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al obtener relaciones' });
    });

    test('POST / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al crear relación'));

      const res = await request(app)
        .post('/acudientes-estudiantes')
        .send({ id_acudiente: 1, id_estudiante: 2 });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al crear relación' });
    });

    test('POST /vincular debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al vincular estudiante'));

      const res = await request(app)
        .post('/acudientes-estudiantes/vincular')
        .send({ id_usuario: 1, documento_estudiante: '123456' });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al vincular estudiante' });
    });

    test('GET /mis-estudiantes/:id_usuario debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al consultar estudiantes'));

      const res = await request(app).get('/acudientes-estudiantes/mis-estudiantes/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al consultar estudiantes' });
    });

    test('DELETE /:id_acudiente/:id_estudiante debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al eliminar relación'));

      const res = await request(app).delete('/acudientes-estudiantes/1/2');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al eliminar relación' });
    });
  });
});