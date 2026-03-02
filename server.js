const express = require('express');
const compression = require('compression');
const cors = require('cors');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

// Middleware
app.use(compression());
app.use(cors());
app.use(express.static(path.join(__dirname, 'public')));

// Load data into memory
const allData = require('./data.json');
console.log(`Loaded ${allData.length} records`);

// Pre-compute filter options
const allUFs = [...new Set(allData.map(d => d.UF_SIGLA))].sort();

// --- Helpers ---

function haversine(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLng = (lng2 - lng1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function applyFilters(query) {
  const { region, uf, search } = query;
  let filtered = allData;
  if (region) filtered = filtered.filter(d => d.REGIAO === region);
  if (uf) filtered = filtered.filter(d => d.UF_SIGLA === uf);
  if (search) {
    const s = search.toLowerCase();
    filtered = filtered.filter(d =>
      (d.NOME + ' ' + d.BAIRRO + ' ' + d.LOGRADOURO + ' ' + d.UF_SIGLA + ' ' + d.UF_NOME).toLowerCase().includes(s)
    );
  }
  return filtered;
}

function computeKPIs(filtered) {
  const total = filtered.length;
  const estados = new Set(filtered.map(d => d.UF_SIGLA));
  const municipios = new Set(filtered.map(d => d.IBGE));
  const byState = {};
  filtered.forEach(d => { byState[d.UF_SIGLA] = (byState[d.UF_SIGLA] || 0) + 1; });
  const topEntry = Object.entries(byState).sort((a, b) => b[1] - a[1])[0];
  return {
    total,
    estados: estados.size,
    municipios: municipios.size,
    topEstado: topEntry ? topEntry[0] : null,
    topEstadoCount: topEntry ? topEntry[1] : 0,
    mediaPorEstado: estados.size ? Math.round(total / estados.size) : 0
  };
}

// --- API Routes ---

// GET /api/filters — dropdown options
app.get('/api/filters', (req, res) => {
  res.json({ ufs: allUFs });
});

// GET /api/units — paginated table + KPIs
app.get('/api/units', (req, res) => {
  const { page = 1, limit = 50, sort, order = 'asc' } = req.query;

  let filtered = applyFilters(req.query);

  // Sort
  if (sort) {
    const dir = order === 'desc' ? -1 : 1;
    filtered = [...filtered].sort((a, b) => {
      const va = (a[sort] || '').toString().toLowerCase();
      const vb = (b[sort] || '').toString().toLowerCase();
      return dir * va.localeCompare(vb);
    });
  }

  // KPIs on full filtered set
  const kpis = computeKPIs(filtered);

  // Paginate
  const p = Math.max(1, parseInt(page) || 1);
  const l = Math.min(100, Math.max(1, parseInt(limit) || 50));
  const start = (p - 1) * l;
  const rows = filtered.slice(start, start + l);

  res.json({
    rows,
    total: filtered.length,
    page: p,
    totalPages: Math.max(1, Math.ceil(filtered.length / l)),
    kpis
  });
});

// GET /api/markers — lightweight map data (all filtered, no pagination)
app.get('/api/markers', (req, res) => {
  const filtered = applyFilters(req.query);
  const markers = filtered
    .filter(d => d.LAT && d.LNG && d.LAT !== 0 && d.LNG !== 0)
    .map(d => ({
      LAT: d.LAT,
      LNG: d.LNG,
      NOME: d.NOME,
      UF_SIGLA: d.UF_SIGLA,
      UF_NOME: d.UF_NOME,
      REGIAO: d.REGIAO,
      BAIRRO: d.BAIRRO,
      LOGRADOURO: d.LOGRADOURO,
      CNES: d.CNES
    }));
  res.json(markers);
});

// GET /api/cep/:cep — CEP proximity search
app.get('/api/cep/:cep', async (req, res) => {
  const cep = req.params.cep.replace(/\D/g, '');
  if (cep.length !== 8) return res.status(400).json({ error: 'CEP inválido' });

  try {
    // 1. ViaCEP lookup
    const viaRes = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    const viaData = await viaRes.json();
    if (viaData.erro) return res.status(404).json({ error: 'CEP não encontrado' });

    const { uf, localidade: city, bairro, ibge: ibgeCode } = viaData;
    let userLat, userLng;

    // 2. Nominatim geocoding
    const parts = [bairro, city, uf, 'Brazil'].filter(Boolean);
    const query = encodeURIComponent(parts.join(', '));
    const geoRes = await fetch(
      `https://nominatim.openstreetmap.org/search?q=${query}&format=json&limit=1`,
      { headers: { 'User-Agent': 'DashboardUBS/1.0', 'Accept-Language': 'pt-BR' } }
    );
    const geoData = await geoRes.json();

    if (geoData && geoData.length > 0) {
      userLat = parseFloat(geoData[0].lat);
      userLng = parseFloat(geoData[0].lon);
    } else {
      // Fallback: centroid of UBS in same IBGE municipality
      const sameCity = allData.filter(d => d.IBGE === (ibgeCode || '') && d.LAT && d.LNG);
      if (sameCity.length > 0) {
        userLat = sameCity.reduce((s, d) => s + d.LAT, 0) / sameCity.length;
        userLng = sameCity.reduce((s, d) => s + d.LNG, 0) / sameCity.length;
      }
    }

    if (!userLat || !userLng) {
      // Last fallback: return units in same IBGE/UF
      let fallback = allData.filter(d => d.IBGE === (ibgeCode || ''));
      if (fallback.length === 0) fallback = allData.filter(d => d.UF_SIGLA === uf);
      return res.json({
        location: null,
        nearest: fallback.slice(0, 50),
        label: `${city} - ${uf}`
      });
    }

    // 3. Haversine distance to all UBS with coordinates
    const withDist = allData
      .filter(d => d.LAT && d.LNG)
      .map(d => ({ ...d, dist: haversine(userLat, userLng, d.LAT, d.LNG) }))
      .sort((a, b) => a.dist - b.dist);

    // Show at least 3, expand radius to 1.5x the 3rd closest (min 5km)
    const MIN_RESULTS = 3;
    let nearest;
    if (withDist.length <= MIN_RESULTS) {
      nearest = withDist;
    } else {
      const thirdDist = withDist[MIN_RESULTS - 1].dist;
      const radiusKm = Math.max(thirdDist * 1.5, 5);
      nearest = withDist.filter(d => d.dist <= radiusKm);
      if (nearest.length < MIN_RESULTS) nearest = withDist.slice(0, MIN_RESULTS);
    }

    // Add distance labels
    nearest = nearest.map(d => ({
      ...d,
      distLabel: d.dist < 1 ? `${Math.round(d.dist * 1000)} m` : `${d.dist.toFixed(1)} km`
    }));

    res.json({
      location: {
        lat: userLat,
        lng: userLng,
        label: `${bairro ? bairro + ', ' : ''}${city} - ${uf}`
      },
      nearest
    });
  } catch (err) {
    console.error('CEP search error:', err.message);
    res.status(500).json({ error: 'Erro na busca do CEP' });
  }
});

// Start server
app.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
