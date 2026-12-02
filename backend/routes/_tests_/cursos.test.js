import request from 'supertest';
import express from 'express';
import router from '../cursos.js';

jest.mock('../../db.js');
import pool from '../../db.js';

const app = express();
app.use(express.json());
app.use('/cursos', router);

describe('Pruebas de Caja Blanca - Cursos', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // --- GET /docentes ---

  test('GET /docentes debe retornar lista de docentes activos con id_cargo = 3', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_usuario: 5,
          nombre_completo: 'Carlos Rodríguez',
          correo: 'carlosrodriguez@gmail.com',
        },
      ],
    ]);

    const res = await request(app).get('/cursos/docentes');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].nombre_completo).toBe('Carlos Rodríguez');
    expect(pool.query.mock.calls[0][0]).toContain('p.id_cargo = 3');
  });

  // --- GET / ---

  test('GET / sin búsqueda debe retornar lista paginada por defecto', async () => {
    pool.query
      .mockResolvedValueOnce([
        [
          { id_curso: 1, nombre_curso: '10A', estado: 'Activo', id_director: 5, director: 'Carlos Rodríguez' },
        ],
      ])
      .mockResolvedValueOnce([[{ total: 10 }]]);

    const res = await request(app).get('/cursos');

    expect(res.statusCode).toBe(200);
    expect(res.body.cursos).toHaveLength(1);
    expect(res.body.pagination).toEqual({
      currentPage: 1,
      totalPages: 1,
      totalItems: 10,
      limit: 100,
      hasNextPage: false,
      hasPrevPage: false,
    });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  test('GET / con búsqueda y paginación debe aplicar WHERE y calcular páginas', async () => {
    pool.query
      .mockResolvedValueOnce([[{ id_curso: 2, nombre_curso: '11A', estado: 'Activo', id_director: null, director: null }]])
      .mockResolvedValueOnce([[{ total: 5 }]]);

    const res = await request(app).get('/cursos?page=2&limit=2&search=11');

    expect(res.statusCode).toBe(200);
    expect(pool.query.mock.calls[0][0]).toContain('WHERE c.nombre_curso LIKE ?');
    expect(pool.query.mock.calls[0][1]).toEqual(['%11%', 2, 2]);
    expect(res.body.pagination.currentPage).toBe(2);
    expect(res.body.pagination.totalPages).toBe(3);
    expect(res.body.pagination.hasPrevPage).toBe(true);
    expect(res.body.pagination.hasNextPage).toBe(true);
  });

  // --- GET /:id/estudiantes ---

  test('GET /:id/estudiantes debe retornar los estudiantes matriculados en el curso', async () => {
    pool.query.mockResolvedValueOnce([
      [
        {
          id_estudiante: 10,
          primer_nombre: 'Andrés',
          primer_apellido: 'Casitas',
          numero_documento: '1023373321',
        },
      ],
    ]);

    const res = await request(app).get('/cursos/1/estudiantes');

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(pool.query.mock.calls[0][1]).toEqual(['1']);
  });

  // --- GET /:id ---

  test('GET /:id debe retornar 404 si el curso no existe', async () => {
    pool.query.mockResolvedValueOnce([[]]);

    const res = await request(app).get('/cursos/999');

    expect(res.statusCode).toBe(404);
    expect(res.body.mensaje).toBe('Curso no encontrado');
  });

  test('GET /:id debe retornar el curso si existe', async () => {
    pool.query.mockResolvedValueOnce([
      [{ id_curso: 1, nombre_curso: '10A', estado: 'Activo', id_director: 5, director: 'Carlos Rodríguez' }],
    ]);

    const res = await request(app).get('/cursos/1');

    expect(res.statusCode).toBe(200);
    expect(res.body.id_curso).toBe(1);
    expect(res.body.nombre_curso).toBe('10A');
  });

  // --- POST / ---

  test('POST / debe rechazar con 400 si falta nombre_curso', async () => {
    const res = await request(app).post('/cursos').send({});

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('El nombre del curso es obligatorio');
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('POST / debe rechazar con 400 si ya existe un curso con ese nombre', async () => {
    pool.query.mockResolvedValueOnce([[{ id_curso: 1 }]]);

    const res = await request(app)
      .post('/cursos')
      .send({ nombre_curso: '10A' });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('Ya existe un curso con ese nombre');
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('POST / debe crear curso aplicando valores por defecto si no se envían estado o id_director', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 12 }]);

    const res = await request(app)
      .post('/cursos')
      .send({ nombre_curso: '6B' });

    expect(res.statusCode).toBe(201);
    expect(res.body.id_curso).toBe(12);
    expect(pool.query.mock.calls[1][1]).toEqual(['6B', 'Activo', null]);
  });

  test('POST / debe crear curso con estado e id_director explícitos', async () => {
    pool.query
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([{ insertId: 13 }]);

    const res = await request(app)
      .post('/cursos')
      .send({ nombre_curso: '7A', estado: 'Inactivo', id_director: 5 });

    expect(res.statusCode).toBe(201);
    expect(pool.query.mock.calls[1][1]).toEqual(['7A', 'Inactivo', 5]);
  });

  // --- PUT /:id/director ---

  test('PUT /:id/director debe retornar 404 si el curso no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app)
      .put('/cursos/999/director')
      .send({ id_director: 5 });

    expect(res.statusCode).toBe(404);
    expect(res.body.error).toBe('Curso no encontrado');
  });

  test('PUT /:id/director debe asignar director o null exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .put('/cursos/1/director')
      .send({ id_director: '' });

    expect(res.statusCode).toBe(200);
    expect(res.body.mensaje).toBe('Director asignado correctamente');
    expect(pool.query.mock.calls[0][1]).toEqual([null, '1']);
  });

  // --- PUT /:id ---

  test('PUT /:id debe retornar 404 si el curso no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app)
      .put('/cursos/999')
      .send({ nombre_curso: '10B', estado: 'Activo', id_director: 5 });

    expect(res.statusCode).toBe(404);
    expect(res.body.error).toBe('Curso no encontrado');
  });

  test('PUT /:id debe actualizar el curso exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app)
      .put('/cursos/1')
      .send({ nombre_curso: '10B', estado: 'Activo', id_director: 5 });

    expect(res.statusCode).toBe(200);
    expect(res.body.mensaje).toBe('Curso actualizado correctamente');
    expect(pool.query.mock.calls[0][1]).toEqual(['10B', 'Activo', 5, '1']);
  });

  // --- DELETE /:id ---

  test('DELETE /:id debe retornar 404 si el curso no existe', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 0 }]);

    const res = await request(app).delete('/cursos/999');

    expect(res.statusCode).toBe(404);
    expect(res.body.error).toBe('Curso no encontrado');
  });

  test('DELETE /:id debe eliminar el curso exitosamente', async () => {
    pool.query.mockResolvedValueOnce([{ affectedRows: 1 }]);

    const res = await request(app).delete('/cursos/1');

    expect(res.statusCode).toBe(200);
    expect(res.body.mensaje).toBe('Curso eliminado exitosamente');
  });

  // --- MANEJO DE ERRORES DE BASE DE DATOS (CATCH) ---

  describe('Manejo de Errores de Base de Datos (Catch)', () => {
    test('GET /docentes debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo en docentes'));

      const res = await request(app).get('/cursos/docentes');

      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Fallo en docentes');
    });

    test('GET / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo de conexión'));

      const res = await request(app).get('/cursos');

      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Fallo de conexión');
    });

    test('GET /:id/estudiantes debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al consultar estudiantes'));

      const res = await request(app).get('/cursos/1/estudiantes');

      expect(res.statusCode).toBe(500);
      expect(res.body.error).toBe('Fallo al consultar estudiantes');
    });

    test('GET /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo'));

      const res = await request(app).get('/cursos/1');

      expect(res.statusCode).toBe(500);
    });

    test('POST / debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al insertar'));

      const res = await request(app)
        .post('/cursos')
        .send({ nombre_curso: '8A' });

      expect(res.statusCode).toBe(500);
    });

    test('PUT /:id/director debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al asignar director'));

      const res = await request(app)
        .put('/cursos/1/director')
        .send({ id_director: 5 });

      expect(res.statusCode).toBe(500);
    });

    test('PUT /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al actualizar'));

      const res = await request(app)
        .put('/cursos/1')
        .send({ nombre_curso: '10A', estado: 'Activo' });

      expect(res.statusCode).toBe(500);
    });

    test('DELETE /:id debe capturar error de BD y retornar 500', async () => {
      pool.query.mockRejectedValueOnce(new Error('Fallo al eliminar'));

      const res = await request(app).delete('/cursos/1');

      expect(res.statusCode).toBe(500);
    });
  });
});