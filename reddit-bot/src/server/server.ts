import type {IncomingMessage, ServerResponse} from 'node:http'
import type {PartialJsonValue, UiResponse} from '@devvit/web/shared'
import {checkQueue} from './job.ts'

/** Internal endpoints declared in devvit.json. */
export const Endpoint = {
  CronCheck: '/internal/cron/check-queue',
  MenuCheckNow: '/internal/menu/check-now',
} as const

export async function onReq(req: IncomingMessage, rsp: ServerResponse): Promise<void> {
  try {
    await route(req, rsp)
  } catch (err) {
    const msg = `server error; ${err instanceof Error ? err.stack : err}`
    console.error(msg)
    writeJson(500, {error: msg, status: 500}, rsp)
  }
}

async function route(req: IncomingMessage, rsp: ServerResponse): Promise<void> {
  const path = (req.url ?? '').split('?')[0]
  if (req.method !== 'POST') {
    writeJson(404, {error: 'not found', status: 404}, rsp)
    return
  }
  switch (path) {
    case Endpoint.CronCheck: {
      // Scheduler task: always reply ok so a failed run is simply retried on
      // the next tick; details go to the app logs.
      try {
        await checkQueue()
      } catch (err) {
        console.error(`check-queue failed: ${err instanceof Error ? err.stack : err}`)
      }
      writeJson(200, {}, rsp)
      return
    }
    case Endpoint.MenuCheckNow: {
      let ui: UiResponse
      try {
        const result = await checkQueue()
        ui = {
          showToast: {
            text: `BadgeDrops bot: posted ${result.posted}. ${result.note}`,
            appearance: result.posted ? 'success' : 'neutral',
          },
        }
      } catch (err) {
        ui = {showToast: `BadgeDrops bot failed: ${err instanceof Error ? err.message : err}`}
      }
      writeJson(200, ui as PartialJsonValue, rsp)
      return
    }
    default:
      writeJson(404, {error: 'not found', status: 404}, rsp)
  }
}

function writeJson(status: number, json: PartialJsonValue, rsp: ServerResponse): void {
  const body = JSON.stringify(json)
  rsp.writeHead(status, {
    'Content-Length': Buffer.byteLength(body),
    'Content-Type': 'application/json',
  })
  rsp.end(body)
}
