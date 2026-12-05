const path = require('node:path')
const { createServer } = require('vite')

module.exports = async function startFrontend(config) {
  const address = new URL(config.projects[0].use.baseURL)
  const server = await createServer({
    root: path.resolve(__dirname, '..'),
    server: { host: address.hostname, port: Number(address.port), strictPort: true },
  })

  try {
    await server.listen()
  } catch (error) {
    await server.close()
    throw error
  }

  return () => server.close()
}
