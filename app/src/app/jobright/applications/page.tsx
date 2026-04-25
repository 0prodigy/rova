import KanbanBoard from "../_components/kanban-board";

export const metadata = { title: "Applications — Jobright" };

export default function ApplicationsPage() {
  return (
    <main data-testid="applications-page">
      <KanbanBoard />
    </main>
  );
}
