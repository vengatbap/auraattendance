import { NextResponse } from "next/server";
import { SystemRepository } from "@/modules/platform/system/repository/system.repository";

export async function GET() {
  const connected = await SystemRepository.checkDatabaseConnection();

  if (!connected) {
    return NextResponse.json(
      {
        status: "DOWN",
        database: "DISCONNECTED",
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }

  return NextResponse.json({
    status: "UP",
    database: "CONNECTED",
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  });
}
