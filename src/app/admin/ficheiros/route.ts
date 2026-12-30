import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { MAX_IMAGE_MB, MAX_VIDEO_MB } from "@/lib/catalog";
import { getUser } from "@/server/auth";

/* Autoriza o envio direto do browser para o Blob: os vídeos passam o limite de tamanho de um pedido à Vercel.
   O endereço grava-se depois, pela server action de cada formulário. */
export async function POST(request: Request) {
  if (!(await getUser())) return Response.json({ error: "Sessão terminada." }, { status: 401 });
  if (!process.env.BLOB_READ_WRITE_TOKEN) return Response.json({ error: "O envio de ficheiros não está ligado." }, { status: 503 });
  try {
    const body = (await request.json()) as HandleUploadBody;
    return Response.json(await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname) => {
        const video = /\.mp4$/i.test(pathname);
        return {
          allowedContentTypes: video ? ["video/mp4"] : ["image/jpeg", "image/png", "image/webp"],
          maximumSizeInBytes: (video ? MAX_VIDEO_MB : MAX_IMAGE_MB) * 1024 * 1024,
          addRandomSuffix: true,
        };
      },
    }));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Não foi possível preparar o envio." }, { status: 400 });
  }
}
