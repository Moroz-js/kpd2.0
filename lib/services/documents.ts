import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { documentKinds, documentUrl, extensions, MAX_FILE } from "@/lib/documents";

export const ownerSchema = z.object({ owner: z.enum(["order", "charge"]), ownerId: z.string().min(1) });
export const patchDocument = z.object({
  title: z.string().trim().min(1).max(4096),
  kind: z.string().min(1),
  visible: z.boolean(),
}).partial().strict().refine((input) => Object.keys(input).length > 0);
export const newDocument = ownerSchema.extend({
  title: z.string().trim().min(1).max(4096),
  kind: z.string().min(1),
  visible: z.boolean().default(true),
  url: z.string().trim().max(4096).refine((url) => !!documentUrl(url)).optional(),
  filename: z.string().min(1).max(255).refine((name) => !/[\\/\r\n]/.test(name)
    && extensions.some((ext) => name.toLowerCase().endsWith(ext))).optional(),
  size: z.number().int().positive().max(MAX_FILE).optional(),
}).refine((v) => documentKinds[v.owner].includes(v.kind)
  && (v.url ? !v.filename && !v.size : !!v.filename && !!v.size));

export const auditFields = {
  title: true,
  charge: { select: { id: true, chargeNumber: true } },
  order: { select: { id: true, orderNumber: true } },
} as const;

export async function auditDocument(tx: Prisma.TransactionClient, userId: string,
  doc: Prisma.BusinessDocumentGetPayload<{ select: typeof auditFields }>, added: boolean) {
  await tx.activityLog.create({ data: {
    action: "update", userId,
    entityType: doc.order ? "Order" : "Charge",
    entityId: doc.order?.id ?? doc.charge!.id,
    entityLabel: doc.order?.orderNumber ?? doc.charge!.chargeNumber,
    changes: JSON.stringify({ document: { from: added ? null : doc.title, to: added ? doc.title : null } }),
  } });
}

export function matchesFile(filename: string, data: Buffer) {
  const ext = filename.toLowerCase().split(".").pop()!;
  const signatures: Record<string, string> = {
    pdf: "255044462d", jpg: "ffd8ff", jpeg: "ffd8ff", png: "89504e470d0a1a0a",
    doc: "d0cf11e0a1b11ae1", xls: "d0cf11e0a1b11ae1", docx: "504b0304", xlsx: "504b0304",
  };
  return !!signatures[ext] && data.subarray(0, 8).toString("hex").startsWith(signatures[ext]);
}
