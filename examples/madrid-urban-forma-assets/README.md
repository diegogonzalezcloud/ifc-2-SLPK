# Example 1 · Madrid urban block with Autodesk Forma Build Assets

**[Open this example in ifc-2-SLPK →](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=1)** · **[View the SLPK in SLPK Viewer →](https://diegogonzalezcloud.github.io/slpk-viewer/?slpk=https://diegogonzalezcloud.github.io/ifc-2-SLPK/examples/madrid-urban-forma-assets/madrid_urban_forma_assets.slpk)**

| File | What it is |
|---|---|
| `urban_S500_forma_assets.ifc` | IFC4.3 urban block in Chamberí, Madrid: 780 objects (buildings, roads, green areas), georeferenced with `IfcMapConversion` in EPSG:25830. Twenty buildings carry a `Forma_Asset` property set. |
| `forma_assets_urban_building.xlsx` | Autodesk Forma Build Assets export: 16 assets of the category "Urban Building", with a `GlobalId` custom attribute holding the IFC GlobalId |
| `madrid_urban_forma_assets.slpk` | The result: SLPK in EPSG:3857 with 26 fields, colours by asset status and links to Forma |

## Step by step

1. Open ifc-2-SLPK and drop `urban_S500_forma_assets.ifc`. The app reads its georeferencing from the IFC.
2. In step 3, drop `forma_assets_urban_building.xlsx`. The app links the 16 assets to their buildings through the `GlobalId` column.
3. Paste the Forma project ID or any Forma URL of the project to create the links. Here: `b0f201d9-20b1-4c1e-878e-d5d6b1cd9b3f`.
4. Click a building to see its attributes. Switch between asset status and original colours.
5. Create and download the SLPK, and publish it in ArcGIS Online or open it in SLPK Viewer.

The links point to the author's Forma project, so they only open for its members. They show where the data comes from.

The model is derived from OpenStreetMap data, © OpenStreetMap contributors, available under the Open Database License (ODbL).
