import { getSessionUser } from "@/lib/auth";
import { isAdmin } from "@/lib/permissions";
import { redirect, notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { resolveDataSource, SnapshotSourceError } from "@/lib/snapshots/data-source";
import { ProjectDashboardClient } from "./ProjectDashboardClient";

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ compare?: string; snapshotA?: string; snapshotB?: string }>;
}) {
  const me = await getSessionUser();
  if (!me) redirect("/login");

  const { id } = await params;
  const project = await prisma.project.findUnique({ where: { id } });
  const admin = isAdmin(me);
  if (!project) {
    if (!admin) notFound();
    const { compare, snapshotA, snapshotB } = await searchParams;
    if (compare !== "1") notFound();
    const snapshots = [...new Set([snapshotA, snapshotB])].filter(
      (source): source is string => typeof source === "string" && source !== "live",
    );
    const matches = await Promise.all(snapshots.map(async (snapshot) => {
      try {
        const source = await resolveDataSource(snapshot);
        const projects = await source.query("Project", { where: { id }, select: { id: true } });
        return projects.length > 0;
      } catch (error) {
        if (error instanceof SnapshotSourceError) return false;
        throw error;
      }
    }));
    if (!matches.some(Boolean)) notFound();
  }

  if (!admin && project?.responsibleUserId !== me.id) {
    redirect("/admin/projects");
  }

  return <ProjectDashboardClient projectId={id} isAdmin={admin} canManagePlan={true} />;
}
