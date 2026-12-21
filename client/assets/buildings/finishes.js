// Plans store finish names, or a plain hex colour for unpatterned details.
// Pattern IDs are consumed by the building material in surface.js.
export const patterns = {plain:0,brick:1,siding:2,wood:3,concrete:4,metal:5,tile:6,lamp:7,glass:8,switch:9}
export const finishes = {
  'red-brick':      {color:0xad5540,pattern:'brick'},
  limestone:       {color:0xd4c9b1,pattern:'brick'},
  'buff-brick':     {color:0xccaa7b,pattern:'brick'},
  'brown-brick':    {color:0x814536,pattern:'brick'},
  'sage-siding':    {color:0x809c96,pattern:'siding'},
  'blue-siding':    {color:0x537994,pattern:'siding'},
  'red-siding':     {color:0xbb3431,pattern:'siding'},
  'cream-siding':   {color:0xead9b8,pattern:'siding'},
  cedar:            {color:0xb96b3a,pattern:'wood'},
  oak:              {color:0xd9af7d,pattern:'wood'},
  concrete:         {color:0xa7aba5,pattern:'concrete'},
  'dark-concrete':  {color:0x747f83,pattern:'concrete'},
  paving:           {color:0xbdb9ad,pattern:'concrete'},
  asphalt:          {color:0x565e61,pattern:'plain'},
  'brushed-steel':  {color:0xc3cbd0,pattern:'metal'},
  'office-glass':    {color:0x64b8c5,pattern:'glass'},
  steel:            {color:0x293940,pattern:'metal'},
  zinc:             {color:0x85949b,pattern:'metal'},
  'slate-metal':    {color:0x374450,pattern:'metal'},
  porcelain:        {color:0xc0c9c5,pattern:'tile'},
  sandstone:        {color:0xd4c5aa,pattern:'tile'},
  plaster:          {color:0xf3e9d8,pattern:'plain'},
  ivory:            {color:0xfff4da,pattern:'plain'},
  yellow:           {color:0xf4b93e,pattern:'plain'},
  glass:            {color:0x78bada,pattern:'glass'},
  'switch-rocker':  {color:0x4c7567,pattern:'switch'},
  'warm-light':     {color:0xffdc98,pattern:'lamp'},
  'cool-light':     {color:0xe4f4ff,pattern:'lamp'},
  'street-light':   {color:0xffedce,pattern:'lamp'},
  'blue-light':     {color:0x248dff,pattern:'lamp'},
  'warning-light':  {color:0xff5031,pattern:'lamp'}
}

export function finish(name) {
  if (Number.isInteger(name) && name>=0 && name<=0xffffff) return {color:name,pattern:'plain'}
  if (!Object.hasOwn(finishes,name)) throw new RangeError('Unknown finish '+name)
  return finishes[name]
}
