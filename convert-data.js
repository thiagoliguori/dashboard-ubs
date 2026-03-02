const fs = require('fs');
const Papa = require('papaparse');

const UF_MAP = {
  '11':'RO','12':'AC','13':'AM','14':'RR','15':'PA','16':'AP','17':'TO',
  '21':'MA','22':'PI','23':'CE','24':'RN','25':'PB','26':'PE','27':'AL','28':'SE','29':'BA',
  '31':'MG','32':'ES','33':'RJ','35':'SP',
  '41':'PR','42':'SC','43':'RS',
  '50':'MS','51':'MT','52':'GO','53':'DF'
};

const REGION_MAP = {
  'AC':'Norte','AL':'Nordeste','AM':'Norte','AP':'Norte','BA':'Nordeste',
  'CE':'Nordeste','DF':'Centro-Oeste','ES':'Sudeste','GO':'Centro-Oeste',
  'MA':'Nordeste','MG':'Sudeste','MS':'Centro-Oeste','MT':'Centro-Oeste',
  'PA':'Norte','PB':'Nordeste','PE':'Nordeste','PI':'Nordeste','PR':'Sul',
  'RJ':'Sudeste','RN':'Nordeste','RO':'Norte','RR':'Norte',
  'RS':'Sul','SC':'Sul','SE':'Nordeste','SP':'Sudeste','TO':'Norte'
};

const UF_NAMES = {
  'AC':'Acre','AL':'Alagoas','AM':'Amazonas','AP':'Amapá','BA':'Bahia',
  'CE':'Ceará','DF':'Distrito Federal','ES':'Espírito Santo','GO':'Goiás',
  'MA':'Maranhão','MG':'Minas Gerais','MS':'Mato Grosso do Sul','MT':'Mato Grosso',
  'PA':'Pará','PB':'Paraíba','PE':'Pernambuco','PI':'Piauí','PR':'Paraná',
  'RJ':'Rio de Janeiro','RN':'Rio Grande do Norte','RO':'Rondônia','RR':'Roraima',
  'RS':'Rio Grande do Sul','SC':'Santa Catarina','SE':'Sergipe','SP':'São Paulo','TO':'Tocantins'
};

const csv = fs.readFileSync('./data.csv', 'utf-8');
const { data } = Papa.parse(csv, { header: true, delimiter: ';', skipEmptyLines: true });

const records = data.map(row => {
  const ufCode = (row.UF || '').trim();
  const sigla = UF_MAP[ufCode] || ufCode;
  const lat = parseFloat((row.LATITUDE || '').replace(',', '.'));
  const lng = parseFloat((row.LONGITUDE || '').replace(',', '.'));
  return {
    CNES: (row.CNES || '').replace(/"/g, '').trim(),
    UF: ufCode,
    UF_SIGLA: sigla,
    UF_NOME: UF_NAMES[sigla] || sigla,
    REGIAO: REGION_MAP[sigla] || '',
    IBGE: (row.IBGE || '').replace(/"/g, '').trim(),
    NOME: (row.NOME || '').replace(/"/g, '').trim(),
    LOGRADOURO: (row.LOGRADOURO || '').replace(/"/g, '').trim(),
    BAIRRO: (row.BAIRRO || '').replace(/"/g, '').trim(),
    LAT: isNaN(lat) ? null : lat,
    LNG: isNaN(lng) ? null : lng
  };
}).filter(r => r.NOME);

fs.writeFileSync('./data.json', JSON.stringify(records));
console.log(`Converted ${records.length} records to data.json`);
