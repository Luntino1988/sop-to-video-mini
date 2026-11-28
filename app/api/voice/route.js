export function GET() {
  return Response.json({mode: process.env.ELEVENLABS_API_KEY ? "elevenlabs" : "placeholder"});
}
