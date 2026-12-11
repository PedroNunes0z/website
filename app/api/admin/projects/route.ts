import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { projectSchema } from "@/lib/project-schema";
import { getProjects, saveProject } from "@/lib/projects";
import { isAdminSession } from "@/lib/auth";
import { isSameOrigin } from "@/lib/request-security";

export async function GET() {
  if (!(await isAdminSession())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }
  return NextResponse.json({ projects: await getProjects() });
}

export async function POST(request: NextRequest) {
  if (!isSameOrigin(request) || !(await isAdminSession())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const payload = projectSchema.parse(await request.json());
    const project = await saveProject(payload);
    return NextResponse.json({ project }, { status: payload.id ? 200 : 201 });
  } catch (error) {
    if (error instanceof ZodError) {
      return NextResponse.json({ error: "Revise os campos do projeto.", fields: error.flatten() }, { status: 400 });
    }
    if (error instanceof Error && error.message === "STORAGE_NOT_CONFIGURED") {
      return NextResponse.json({ error: "Configure o Redis para salvar projetos." }, { status: 503 });
    }
    return NextResponse.json({ error: "Não foi possível salvar o projeto." }, { status: 500 });
  }
}
