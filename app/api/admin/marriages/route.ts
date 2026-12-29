import { requireOwner } from "@/lib/auth";
import { jsonError } from "@/lib/http";
import { reviewMarriage } from "@/lib/parent-marriages";

export async function POST(request: Request) {
  try {
    await requireOwner();
    const { a, b, decision } = await request.json();
    if (typeof a !== "string" || typeof b !== "string" || !["confirm","skip"].includes(decision)) {
      throw new Error("Проверьте выбранную пару и действие");
    }
    await reviewMarriage(a,b,decision === "confirm");
    return Response.json({ok:true});
  } catch (error) {
    return jsonError(error);
  }
}
