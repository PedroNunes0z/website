import { NextRequest, NextResponse } from "next/server";
import { deleteProject } from "@/lib/projects";
import { isAdminSession } from "@/lib/auth";
import { isSameOrigin } from "@/lib/request-security";

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!isSameOrigin(request) || !(await isAdminSession())) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const deleted = await deleteProject(id);
    return deleted
      ? NextResponse.json({ ok: true })
      : NextResponse.json({ error: "Projeto não encontrado." }, { status: 404 });
  } catch (error) {
    if (error instanceof Error && error.message === "STORAGE_NOT_CONFIGURED") {
      return NextResponse.json({ error: "Configure o Redis para excluir projetos." }, { status: 503 });
    }
    return NextResponse.json({ error: "Não foi possível excluir o projeto." }, { status: 500 });
  }
}
