import { Router } from 'express';
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  listRunsByProject,
  updateProject,
} from '../db/repository.js';

export const projectsRouter = Router();

projectsRouter.get('/', (_req, res) => {
  res.json(listProjects());
});

projectsRouter.post('/', (req, res) => {
  const { name, description, color, targetUrl, repoPath } = req.body ?? {};
  if (!name || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'Nama proyek wajib diisi.' });
    return;
  }
  const project = createProject({ name, description, color, targetUrl, repoPath });
  res.status(201).json(project);
});

projectsRouter.get('/:id', (req, res) => {
  const project = getProject(req.params.id);
  if (!project) {
    res.status(404).json({ error: 'Proyek tidak ditemukan.' });
    return;
  }
  const runs = listRunsByProject(project.id);
  res.json({ project, runs });
});

projectsRouter.put('/:id', (req, res) => {
  const updated = updateProject(req.params.id, req.body ?? {});
  if (!updated) {
    res.status(404).json({ error: 'Proyek tidak ditemukan.' });
    return;
  }
  res.json(updated);
});

projectsRouter.delete('/:id', (req, res) => {
  const ok = deleteProject(req.params.id);
  if (!ok) {
    res.status(404).json({ error: 'Proyek tidak ditemukan.' });
    return;
  }
  res.json({ deleted: true });
});
