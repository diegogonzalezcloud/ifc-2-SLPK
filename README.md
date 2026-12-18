# ifc-2-SLPK · IFC to Esri SLPK in your browser

A free, open-source web app that converts **IFC** (BIM) models into **Esri SLPK** scene layer packages (I3S 3D objects), entirely in the browser.
Georeference the model, optionally join an **Autodesk Forma Build Assets** export to add asset data, status colours and links back to Forma, and download the `.slpk`.

![ifc-2-SLPK with the Madrid example: buildings coloured by asset status and the attributes of the selected asset](docs/images/app-madrid.png)

**[Open ifc-2-SLPK →](https://diegogonzalezcloud.github.io/ifc-2-SLPK/)** · [Try example 1: Madrid + Forma Build Assets](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=1) · [Try example 2: Revit sample in Valencia](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=2)

The workflow:

1) Load an **IFC** model (tested with IFC4 and IFC4.3) exported from Autodesk Revit, Civil 3D or any other BIM tool.
2) **Georeference** it: from the IFC itself (`IfcMapConversion`), with reference points picked on the model and on a map, or by typing the origin coordinates.
3) **Optional:** add the **Autodesk Forma Build Assets** export (`.xlsx` or `.csv`). Without it, the workflow is 100% open: IFC in, SLPK out.
4) **Create and download the SLPK**, then publish it in **ArcGIS Online** or open it with **[SLPK Viewer](https://diegogonzalezcloud.github.io/slpk-viewer/)**, no account needed.

Your files never leave the browser: there is no conversion server.

## Features

- **IFC → SLPK** (I3S 1.7, `3DObject` scene layer): one feature per IFC object with its own colour and attributes (name, IFC class, GlobalId, Tag/Revit ElementId).
- **Three ways to georeference:**
  - read `IfcMapConversion` from the IFC;
  - pick one or two points on the model and give their latitude/longitude, pasted or chosen on a street or satellite map;
  - type the origin (EPSG, easting, northing, height, rotation).
- **Optional Autodesk Forma Build Assets** data:
  - automatic join on the IFC GlobalId or any other IFC field;
  - asset name, category, status, description and custom attributes;
  - colours by asset status;
  - links back to Forma: Asset, Files, Packages, Photos, Sheets, Forms, Correspondence and Issues.
- **Asset position:**
  - keep the IFC geometry, or move linked buildings to the asset latitude/longitude;
  - assets with coordinates but no IFC object become markers.
- **3D preview and editing:**
  - toggle between asset status and original colours;
  - pick an object to see its attributes, and unlock them to edit values before exporting.
- **Output coordinate system:** WGS 84 / Web Mercator (EPSG:3857, recommended) or the coordinate system of the IFC.
- **Interface:** English and Spanish, built-in **About** dialog.
- **Hosting:** static files on **GitHub Pages**, no backend.

![Georeferencing the Revit sample with a reference point on the satellite map; the blue outline is the current model footprint](docs/images/app-georef-map.jpg)

## 🧪 Try the examples

Both examples are in [`examples/`](examples/), each with its IFC, the SLPK it produces, and a short guide.

| | Example 1 · Madrid | Example 2 · Valencia |
|---|---|---|
| Model | Urban block in Chamberí, Madrid: 780 objects generated from OpenStreetMap | Autodesk Revit basic sample project exported to IFC4: 447 objects |
| Georeferencing | In the IFC (`IfcMapConversion`, EPSG:25830) | None in the IFC: placed in Valencia with the app (EPSG:25830) |
| Forma Build Assets | 16 assets joined on the IFC GlobalId, with status colours and Forma links | Not used: fully open workflow |
| Open in the app | **[Example 1 →](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=1)** | **[Example 2 →](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=2)** |
| View the SLPK | **[In SLPK Viewer →](https://diegogonzalezcloud.github.io/slpk-viewer/?slpk=https://diegogonzalezcloud.github.io/ifc-2-SLPK/examples/madrid-urban-forma-assets/madrid_urban_forma_assets.slpk)** | **[In SLPK Viewer →](https://diegogonzalezcloud.github.io/slpk-viewer/?slpk=https://diegogonzalezcloud.github.io/ifc-2-SLPK/examples/valencia-revit-sample/valencia_revit_sample.slpk)** |
| Files | [IFC, Excel, SLPK and guide](examples/madrid-urban-forma-assets/) | [IFC, SLPK and guide](examples/valencia-revit-sample/) |

![The Revit sample project in ifc-2-SLPK, with the attributes of a window, including its Revit ElementId in TAG](docs/images/app-valencia.png)

The Forma links of example 1 point to the author's Forma project, so they only open for its members. They are there to show where the data comes from.

## Publish or view the SLPK

### Option 1 · ArcGIS Online

1) Sign in to [ArcGIS Online](https://www.arcgis.com/) and open **Content → New item → Your device**.
2) Choose the `.slpk` file and keep the option to **create a hosted scene layer**.
3) Open the new layer in **Scene Viewer**. Click an object to see its attributes and, in example 1, the links to Forma.

![Example 1 published in ArcGIS Online Scene Viewer, with the asset attributes and the links to Forma in the pop-up](docs/images/arcgis-online-madrid.jpg)

### Option 2 · SLPK Viewer (no account needed)

**[SLPK Viewer](https://diegogonzalezcloud.github.io/slpk-viewer/)** ([GitHub repository](https://github.com/diegogonzalezcloud/slpk-viewer)) is another open-source app by the same author. It shows SLPK files on a 2D/3D map in your browser, and it can export a web page with the model inside to share it.

![Example 1 in SLPK Viewer over OpenStreetMap](docs/images/slpk-viewer-madrid.jpg)

![Example 2 in SLPK Viewer over satellite imagery, next to Avinguda d'Antonio Ferrandis in Valencia](docs/images/slpk-viewer-valencia.jpg)

## Autodesk Forma Build Assets

In Forma, assets can be created from the objects of a 3D model. Store the IFC **GlobalId** in a custom asset attribute and export the asset list to Excel. ifc-2-SLPK detects that column and links each asset to its IFC object. The join column and the IFC field can also be chosen by hand.

![Forma Build Assets list with status colours on the 3D model](docs/images/forma-build-assets.jpg)

Each linked object gets these SLPK fields:

| Field | Content |
|---|---|
| `IS_ASSET`, `ASSET_ID`, `ASSET_NAME`, `ASSET_CATEGORY`, `ASSET_STATUS`, `ASSET_DESCRIPTION` | Asset data from the export |
| Custom attributes | Any other filled column of the export, as chosen in the app |
| `FORMA_ASSET` | Link to the asset in Forma (needs the Forma project ID or any Forma URL of the project) |
| `FORMA_FILES`, `FORMA_PACKAGES`, `FORMA_PHOTOS`, `FORMA_SHEETS`, `FORMA_FORMS`, `FORMA_CORRESPONDENCE`, `FORMA_ISSUES` | Links to the project modules in Forma |

![The Madrid IFC in the Forma 3D viewer](docs/images/forma-3d-viewer.jpg)

## SLPK format

The output follows Esri's open **[I3S / SLPK specification](https://github.com/Esri/i3s-spec)** (I3S 1.7, `3DObject` layer, `meshpyramids` profile):

- STORE zip with gzip-compressed resources;
- one node with per-vertex colours;
- per-feature IDs and face ranges;
- UTF-8 string attributes.

## Privacy

- The IFC and the asset export are read and converted in your browser. They are not uploaded anywhere.
- The app only requests these from the internet:
  - map tiles from OpenStreetMap or Esri World Imagery, only when you open the georeferencing map;
  - the definition of an unusual EPSG code from [epsg.io](https://epsg.io/), which receives only the code number.
- The sample links load the example files from this repository.

## Repository layout

```text
ifc-2-SLPK/
├── .github/workflows/deploy-pages.yml    # Deploys the app to GitHub Pages
├── css/app.css                           # Styles
├── docs/images/                          # Screenshots for this README
├── examples/
│   ├── madrid-urban-forma-assets/        # Example 1: IFC + Forma Build Assets export + SLPK
│   └── valencia-revit-sample/            # Example 2: Revit sample IFC + SLPK
├── js/
│   ├── main.js                           # User interface
│   ├── ifc-reader.js                     # IFC geometry and properties (web-ifc)
│   ├── geo.js                            # Georeferencing and coordinate systems (proj4)
│   ├── map-picker.js                     # Map for reference points (MapLibre)
│   ├── assets.js                         # Forma Build Assets export and join
│   ├── scene-data.js                     # Features, colours and attributes
│   ├── slpk-writer.js                    # SLPK (I3S) writer
│   ├── viewer.js                         # 3D preview (three.js)
│   └── i18n.js                           # English and Spanish texts
├── vendor/                               # Third-party libraries with their licences
├── index.html                            # The app
├── llms.txt                              # Summary for AI assistants
├── LICENSE                               # MIT License
└── README.md
```

To run it locally, serve the folder with any static web server, for example `python -m http.server 8765`, and open `http://localhost:8765`.

## Current limitations

- One node per SLPK, without levels of detail: fine for buildings and districts, but very large models make heavy files.
- Geometry and colours only: textures are not exported.
- Large IFC files need plenty of browser memory.
- The SLPK has been tested in ArcGIS Online and in SLPK Viewer. Other I3S clients may behave differently.

## Credits

Developed by [Diego González Pascual](https://www.linkedin.com/in/diegogonzalezpascual/) with Claude Code.

Built with:
- [web-ifc](https://github.com/ThatOpen/engine_web-ifc), [three.js](https://threejs.org/), [proj4js](https://github.com/proj4js/proj4js), [MapLibre GL JS](https://maplibre.org/), [JSZip](https://stuk.github.io/jszip/), [pako](https://github.com/nodeca/pako) and [SheetJS](https://sheetjs.com/), each under its own licence (see `vendor/`).
- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- Imagery © Esri, Maxar, Earthstar Geographics.
- Example 1 is derived from OpenStreetMap data (ODbL).
- Example 2 is the Autodesk Revit basic sample project.

## Disclaimer

This app is provided "as is", without warranty of any kind. It is **not an official Autodesk or Esri solution**. It is provided for demonstration purposes only, and any professional use is at the user's own responsibility. Autodesk, Revit and Forma are trademarks of Autodesk, Inc. Esri, ArcGIS and SLPK are trademarks of Esri.

## License

This project is released under the [MIT License](LICENSE). Third-party libraries in `vendor/` remain subject to their own licences.

---

## 🇪🇸 En español

**ifc-2-SLPK** es una aplicación web gratuita y de código abierto que convierte modelos **IFC** en paquetes de capas de escena **SLPK** de Esri, todo en el navegador: los archivos no se suben a ningún servidor.

**[Abrir ifc-2-SLPK →](https://diegogonzalezcloud.github.io/ifc-2-SLPK/)** · [Ejemplo 1: Madrid con Forma Build Assets](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=1) · [Ejemplo 2: modelo de Revit en Valencia](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=2)

Cómo se usa:

1) Carga un **IFC** (probado con IFC4 e IFC4.3).
2) **Georreferéncialo**:
   - desde el propio IFC (`IfcMapConversion`);
   - con uno o dos puntos marcados en el modelo y situados en un mapa de calles o de satélite;
   - escribiendo las coordenadas del origen.
3) **Opcional:** añade la exportación de **Autodesk Forma Build Assets**. La app une cada asset con su objeto IFC por el GlobalId y añade:
   - los datos del asset;
   - colores por estado;
   - enlaces a Forma: Asset, Files, Packages, Photos, Sheets, Forms, Correspondence e Issues.

   Sin este paso, el flujo es 100 % abierto.
4) **Crea y descarga el SLPK** y publícalo:
   - en **ArcGIS Online:** Contenido → Nuevo elemento → Tu dispositivo, y crea una capa de escena alojada;
   - o ábrelo sin cuenta en **[SLPK Viewer](https://diegogonzalezcloud.github.io/slpk-viewer/)** ([repositorio](https://github.com/diegogonzalezcloud/slpk-viewer)).

La carpeta [`examples/`](examples/) incluye los dos IFC y sus SLPK para que cualquiera pueda probarlos. Los enlaces a Forma del ejemplo 1 llevan al proyecto del autor y solo funcionan para sus miembros: están para mostrar de dónde vienen los datos. El formato de salida sigue la [especificación I3S/SLPK de Esri](https://github.com/Esri/i3s-spec).

Esta aplicación se ofrece "tal cual", sin garantías de ningún tipo. **No es una solución oficial de Autodesk ni de Esri.** Se ofrece solo con fines de demostración, y cualquier uso profesional es responsabilidad del usuario. Licencia MIT.

<!-- Keywords: IFC to SLPK converter, IFC2SLPK, convert IFC to SLPK, IFC to I3S, BIM to GIS, GeoBIM, IFC to ArcGIS Online, Revit to SLPK via IFC, Autodesk Forma Build Assets, scene layer package, web-ifc, client-side, open source -->
