import { projectSchema, type ProjectPayload } from "@/lib/project-schema";
import { getReadRedis, getRedis } from "@/lib/redis";
import type { Project } from "@/lib/types";

const PROJECTS_KEY = "pedronunes:projects:v1";

function sortByDate(projects: Project[]) {
  return [...projects].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

async function readProjects(): Promise<Project[]> {
  const redis = getReadRedis();
  if (!redis) return [];
  try {
    return (await redis.get<Project[]>(PROJECTS_KEY)) ?? [];
  } catch (error) {
    console.warn("[projects] leitura do Redis falhou:", error);
    return [];
  }
}

export async function getProjects() {
  return sortByDate(await readProjects());
}

export async function getFeaturedProject() {
  const projects = await getProjects();
  return projects.find((project) => project.featured) ?? null;
}

export async function saveProject(payload: ProjectPayload) {
  const redis = getRedis();
  if (!redis) {
    throw new Error("STORAGE_NOT_CONFIGURED");
  }

  const input = projectSchema.parse(payload);
  const projects = (await redis.get<Project[]>(PROJECTS_KEY)) ?? [];
  const now = new Date().toISOString();
  const existingIndex = input.id
    ? projects.findIndex((project) => project.id === input.id)
    : -1;

  const project: Project = {
    ...input,
    id: input.id ?? crypto.randomUUID(),
    createdAt: existingIndex >= 0 ? projects[existingIndex].createdAt : now,
    updatedAt: now,
  };

  // Um único projeto principal por vez: ele é exibido na tela inicial.
  const cleared = project.featured
    ? projects.map((item) => (item.id === project.id ? item : { ...item, featured: false }))
    : projects;
  const next = existingIndex >= 0
    ? cleared.map((item) => (item.id === project.id ? project : item))
    : [...cleared, project];

  await redis.set(PROJECTS_KEY, next);
  return project;
}

export async function deleteProject(id: string) {
  const redis = getRedis();
  if (!redis) throw new Error("STORAGE_NOT_CONFIGURED");

  const projects = (await redis.get<Project[]>(PROJECTS_KEY)) ?? [];
  const filtered = projects.filter((project) => project.id !== id);
  if (filtered.length === projects.length) return false;

  await redis.set(PROJECTS_KEY, filtered);
  return true;
}
