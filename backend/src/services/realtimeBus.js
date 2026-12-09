const crypto = require('crypto')

class RealtimeBus {
  constructor() {
    this.clients = new Map()
  }

  addClient({ user, res }) {
    const clientId = crypto.randomUUID()
    const client = {
      clientId,
      userId: String(user._id),
      role: user.role || 'student',
      department: user.department || '',
      cgpa: typeof user.cgpa === 'number' ? user.cgpa : null,
      gradYear: typeof user.gradYear === 'number' ? user.gradYear : null,
      res,
    }
    this.clients.set(clientId, client)
    return clientId
  }

  removeClient(clientId) {
    this.clients.delete(clientId)
  }

  getClientCount() {
    return this.clients.size
  }

  writeSse(res, eventName, payload) {
    const eventId = payload?.eventId || crypto.randomUUID()
    const enriched = {
      ...payload,
      eventId,
      sentAt: new Date().toISOString(),
    }
    try {
      res.write(`id: ${eventId}\nevent: ${eventName}\ndata: ${JSON.stringify(enriched)}\n\n`)
      return true
    } catch {
      return false
    }
  }

  publishToUser(userId, eventName, payload) {
    const targetId = String(userId)
    let delivered = 0
    for (const [clientId, client] of this.clients.entries()) {
      if (client.userId === targetId) {
        const ok = this.writeSse(client.res, eventName, payload)
        if (ok) {
          delivered += 1
        } else {
          this.clients.delete(clientId)
        }
      }
    }
    return delivered
  }

  publishToEligibleStudents({ dept = [], minCgpa = 0, minGradYear = 0 } = {}, eventName, payload) {
    const normalizedDepts = Array.isArray(dept)
      ? dept.map((d) => String(d).trim().toUpperCase()).filter(Boolean)
      : []

    let delivered = 0
    for (const [clientId, client] of this.clients.entries()) {
      let match = true
      if (client.role !== 'admin') {
        if (normalizedDepts.length > 0 && client.department) {
          if (!normalizedDepts.includes(client.department.trim().toUpperCase())) {
            match = false
          }
        }
        if (typeof minCgpa === 'number' && minCgpa > 0 && client.cgpa !== null && client.cgpa < minCgpa) {
          match = false
        }
        if (
          typeof minGradYear === 'number' &&
          minGradYear > 0 &&
          client.gradYear !== null &&
          client.gradYear < minGradYear
        ) {
          match = false
        }
      }

      if (match) {
        const ok = this.writeSse(client.res, eventName, payload)
        if (ok) {
          delivered += 1
        } else {
          this.clients.delete(clientId)
        }
      }
    }
    return delivered
  }

  broadcast(eventName, payload) {
    let delivered = 0
    for (const [clientId, client] of this.clients.entries()) {
      const ok = this.writeSse(client.res, eventName, payload)
      if (ok) {
        delivered += 1
      } else {
        this.clients.delete(clientId)
      }
    }
    return delivered
  }
}

const realtimeBus = new RealtimeBus()

module.exports = {
  RealtimeBus,
  realtimeBus,
}
