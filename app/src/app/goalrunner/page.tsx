import Link from "next/link";

export default function GoalRunnerLanding() {
  return (
    <main className="max-w-3xl mx-auto p-6 space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Rova goal runner</h1>
        <p className="text-sm text-gray-600 mt-1">
          Pick a goal type. The agent runs in the background and surfaces
          ready-to-paste action cards.
        </p>
      </header>

      <ul className="grid gap-3 grid-cols-1 sm:grid-cols-3">
        <li className="border rounded p-4">
          <h2 className="font-semibold">Career</h2>
          <p className="text-sm text-gray-600 mt-1">
            Job leads + tailored cover letters as cards.
          </p>
          <Link href="/goalrunner/career/new"
            className="inline-block mt-3 text-sm underline">Start →</Link>
        </li>
        <li className="border rounded p-4">
          <h2 className="font-semibold">Social growth</h2>
          <p className="text-sm text-gray-600 mt-1">
            Weekly content plan + draft posts as cards.
          </p>
          <Link href="/goalrunner/social/new"
            className="inline-block mt-3 text-sm underline">Start →</Link>
        </li>
        <li className="border rounded p-4">
          <h2 className="font-semibold">Personal</h2>
          <p className="text-sm text-gray-600 mt-1">
            Trip plans, itineraries, research projects.
          </p>
          <Link href="/goalrunner/personal/new"
            className="inline-block mt-3 text-sm underline">Start →</Link>
        </li>
      </ul>

      <Link href="/goalrunner/library"
        className="inline-block text-sm underline">Browse skill + tool library →</Link>
    </main>
  );
}
