const express = require('express')
const path = require('node:path')
const fs = require('node:fs')
const root = path.resolve(__dirname, '../../public')
module.exports = (app, sockets) => {
  if (sockets)
    app.get(['/', '/index.html'], (req, res) => {
      const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
      res
        .type('html')
        .send(
          html.replace(
            '<script src="/app.js">',
            '<script src="/socket.io/socket.io.js"></script><script src="/app.js">',
          ),
        )
    })
  app.use(express.static(root))
}
