import { describe, expect, it } from "vitest";
import { checkSnapshotModels } from "@/scripts/snapshot-worker.mjs";

describe("Реестр финансовых снимков", () => {
  it("учитывает все модели текущей схемы Prisma", () => {
    expect(() => checkSnapshotModels()).not.toThrow();
  });

  it("по-прежнему останавливает создание снимка при появлении неизвестной модели", () => {
    expect(() => checkSnapshotModels([{ name: "FutureModel" }])).toThrow("FutureModel");
  });
});
