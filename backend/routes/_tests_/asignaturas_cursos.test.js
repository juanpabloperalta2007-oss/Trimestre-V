import request from 'supertest';
import express from 'express';
import router from '../asignaturas_cursos.js';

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
app.use('/asignaturas-cursos', router);

describe('Pruebas de Caja Blanca - Asignaturas Cursos', () => {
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

  // --- GET /docentes ---

  test('GET /docentes debe retornar la lista de docentes activos', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_usuario: 10,
          id_persona: 20,
          id_docente: 5,
          nombre_completo: 'Carlos Andrés Ruiz Gómez',
          correo: 'cruiz@colegio.edu.co',
        },
      ],
    ]);

    const res = await request(app).get('/asignaturas-cursos/docentes');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nombre_completo).toBe('Carlos Andrés Ruiz Gómez');
  });

  // --- GET /curso/:id_curso ---

  test('GET /curso/:id_curso debe retornar las materias asignadas al curso', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_asignatura_curso: 1,
          id_asignatura: 3,
          nombre_asignatura: 'Matemáticas',
          nombre_area: 'Exactas',
          id_docente: 5,
          id_curso: 2,
        },
      ],
    ]);

    const res = await request(app).get('/asignaturas-cursos/curso/2');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nombre_asignatura).toBe('Matemáticas');
    expect(pool.query.mock.calls[0][1]).toEqual(['2']);
  });

  // --- POST / ---

  test('POST / debe retornar 400 si falta id_curso o asignaturas no es un arreglo', async () => {
    const res = await request(app)
      .post('/asignaturas-cursos')
      .send({ id_curso: 1, asignaturas: 'no-array' });

    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({
      error: 'El curso y las asignaturas son obligatorios',
    });
    expect(pool.getConnection).toHaveBeenCalledTimes(1);
  });

  test('POST / debe limpiar asignaciones y hacer commit cuando asignaturas está vacío', async () => {
    mockConnection.query.mockResolvedValueOnce([{ affectedRows: 2 }]);

    const res = await request(app)
      .post('/asignaturas-cursos')
      .send({ id_curso: 4, asignaturas: [] });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Configuración guardada correctamente' });
    expect(mockConnection.beginTransaction).toHaveBeenCalledTimes(1);
    expect(mockConnection.query).toHaveBeenCalledTimes(1);
    expect(mockConnection.query.mock.calls[0][1]).toEqual([4]);
    expect(mockConnection.commit).toHaveBeenCalledTimes(1);
    expect(mockConnection.rollback).not.toHaveBeenCalled();
    expect(mockConnection.release).toHaveBeenCalledTimes(1);
  });

  test('POST / debe cubrir todas las ramas de resolución de docente en bloque', async () => {
    mockConnection.query
      // 1. DELETE previo
      .mockResolvedValueOnce([{ affectedRows: 1 }])
      // Item 1: id_docente no enviado -> docId = null
      .mockResolvedValueOnce([{ insertId: 101 }])
      // Item 2: docId existe en docentes
      .mockResolvedValueOnce([[{ id_docente: 7 }]])
      .mockResolvedValueOnce([{ insertId: 102 }])
      // Item 3: docId no en docentes, sí en personas -> crea docente (insertId: 15)
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[{ id_persona: 40 }]])
      .mockResolvedValueOnce([{ insertId: 15 }])
      .mockResolvedValueOnce([{ insertId: 103 }])
      // Item 4: docId no en docentes ni en personas -> docId = null
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 104 }]);

    const res = await request(app)
      .post('/asignaturas-cursos')
      .send({
        id_curso: 6,
        asignaturas: [
          { id_asignatura: 1 },
          { id_asignatura: 2, id_docente: 7 },
          { id_asignatura: 3, id_docente: 40 },
          { id_asignatura: 4, id_docente: 999 },
        ],
      });

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Configuración guardada correctamente' });
    expect(mockConnection.query.mock.calls[1][1]).toEqual([1, 6, null]);
    expect(mockConnection.query.mock.calls[3][1]).toEqual([2, 6, 7]);
    expect(mockConnection.query.mock.calls[6][1]).toEqual([40]);
    expect(mockConnection.query.mock.calls[7][1]).toEqual([3, 6, 15]);
    expect(mockConnection.query.mock.calls[10][1]).toEqual([4, 6, null]);
    expect(mockConnection.commit).toHaveBeenCalledTimes(1);
    expect(mockConnection.release).toHaveBeenCalledTimes(1);
  });

  // --- DELETE /:id ---

  test('DELETE /:id debe retornar 404 si la asignación no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).delete('/asignaturas-cursos/999');

    expect(res.statusCode).toBe(404);
    expect(res.body).toEqual({ error: 'Asignación no encontrada' });
  });

  test('DELETE /:id debe eliminar la asignación exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).delete('/asignaturas-cursos/12');

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ mensaje: 'Asignación eliminada correctamente' });
    expect(pool.query.mock.calls[0][1]).toEqual(['12']);
  });

  // --- MANEJO DE ERRORES DE BASE DE DATOS (CATCH) ---

  describe('Manejo de Errores de Base de Datos (Catch)', () => {
    test('GET /docentes debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al listar docentes'));

      const res = await request(app).get('/asignaturas-cursos/docentes');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al listar docentes' });
    });

    test('GET /curso/:id_curso debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al obtener materias'));

      const res = await request(app).get('/asignaturas-cursos/curso/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al obtener materias' });
    });

    test('POST / debe hacer rollback y release y retornar 500 si falla la transacción', async () => {
      mockConnection.query.mockRejectedValueOnce(new Error('Error en DELETE previo'));

      const res = await request(app)
        .post('/asignaturas-cursos')
        .send({ id_curso: 1, asignaturas: [{ id_asignatura: 2, id_docente: 3 }] });

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Error en DELETE previo' });
      expect(mockConnection.rollback).toHaveBeenCalledTimes(1);
      expect(mockConnection.release).toHaveBeenCalledTimes(1);
    });

    test('DELETE /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al eliminar asignación'));

      const res = await request(app).delete('/asignaturas-cursos/1');

      expect(res.statusCode).toBe(500);
      expect(res.body).toEqual({ error: 'Fallo al eliminar asignación' });
    });
  });
});