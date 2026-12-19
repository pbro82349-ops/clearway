import { getPhoto } from "@/lib/store";

export const dynamic = "force-dynamic";

// GET /api/reports/:id/photo -> the report's photo as an image
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const dataUrl = await getPhoto(id).catch(() => null);
  const match = dataUrl?.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!match) return new Response("Photo not found", { status: 404 });
  return new Response(Buffer.from(match[2], "base64"), {
    headers: { "Content-Type": match[1], "Cache-Control": "public, max-age=3600" },
  });
}
