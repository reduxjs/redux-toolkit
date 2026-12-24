import type { NextApiHandler } from 'next'

/** Rebuilds one static page now. Used by the tests. */
const handler: NextApiHandler = async (req, res) => {
  try {
    await res.revalidate(String(req.query.path))
    res.json({ revalidated: true })
  } catch {
    res.status(500).json({ revalidated: false })
  }
}

export default handler
