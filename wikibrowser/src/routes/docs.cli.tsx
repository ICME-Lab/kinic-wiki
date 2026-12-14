import { createFileRoute } from "@tanstack/react-router";
import CliPage from "@/app/docs/cli/page";
import { routeHead } from "@/lib/route-head";

export const Route = createFileRoute("/docs/cli")({ head: () => routeHead("Kinic Wiki CLI", "Install and use kinic-vfs-cli for Kinic Wiki databases, Vault encrypted .env secrets, Skill Registry workflows, and local agent plugins."), component: CliPage });
