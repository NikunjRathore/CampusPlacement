require('dotenv').config()

const app = require('./app')
const { connectDb } = require('./config/db')

const port = Number(process.env.PORT) || 3000
const host = '0.0.0.0'

app.listen(port, host, () => {
  console.log(`Server running on http://${host}:${port}`)
  connectDb()
})
