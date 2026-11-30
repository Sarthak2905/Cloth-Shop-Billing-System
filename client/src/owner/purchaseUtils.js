// Fabric (meter) items are bought in meters on screen but stored as whole centimetres.
export const quantityToStored = (unit, text) => {
  const n = Number(String(text).trim())
  if (!Number.isFinite(n) || n <= 0) return null
  if (unit === 'meter') {
    const cm = Math.round(n * 100)
    return cm >= 1 ? cm : null
  }
  return Number.isInteger(n) ? n : null
}

export const storedToQuantity = (unit, stored) =>
  unit === 'meter' ? `${stored / 100} m` : `${stored}`

// price x quantity (meter items: price per meter x cm / 100), same rule as the server
export const lineTotalPaise = (unit, costPaise, stored) =>
  unit === 'meter' ? Math.round((costPaise * stored) / 100) : costPaise * stored
