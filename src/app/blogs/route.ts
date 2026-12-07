import { NextResponse } from 'next/server';

export function GET() {
  return NextResponse.redirect(new URL('/newsletter', 'https://extellsystems.com'), 308);
}
