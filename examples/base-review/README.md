# Manhattan revision exercise

Run `node scripts/serve.mjs` and open `/examples/base-review/` or `/examples/base-review/?lang=zh-CN`. Compare the two drawings, switch to split view, review the highlighted change and select the text you want to transfer. The active document can be exported as a DXF copy.

The street and building geometry in `streets.js` comes from NYC Open Data [Building Footprints](https://data.cityofnewyork.us/d/5zhs-2jue) and [Roadbeds](https://data.cityofnewyork.us/d/i36f-5ih7). See the [Lower Manhattan sample record](../../docs/media/lower-manhattan/run.json). The subset retains 942 whole segments with both endpoints in the local metre window [1880,2200) × [1280,1520). Coordinates are stored as integer centimetres in the source drawing’s local coordinate system. There is no runtime download.

The annotations, transformation and local change are synthetic. They illustrate a design review and do not document construction or an actual change in New York. See [review limits](../../docs/base-review.md).
