# Example 2 · Revit sample project placed in Valencia

**[Open this example in ifc-2-SLPK →](https://diegogonzalezcloud.github.io/ifc-2-SLPK/?sample=2)** · **[View the SLPK in SLPK Viewer →](https://diegogonzalezcloud.github.io/slpk-viewer/?slpk=https://diegogonzalezcloud.github.io/ifc-2-SLPK/examples/valencia-revit-sample/valencia_revit_sample.slpk)**

A fully open workflow: one IFC in, one SLPK out, without Forma data.

| File | What it is |
|---|---|
| `rac_basic_sample_project.ifc` | The Autodesk Revit basic sample project, exported from Revit 2026 to IFC4 (Reference View): 447 objects, with no georeferencing |
| `valencia_revit_sample.slpk` | The result: SLPK in EPSG:3857, placed on a field next to Avinguda d'Antonio Ferrandis, Valencia (Spain). Each object has NAME, IFC_CLASS, GLOBALID and TAG, the Revit ElementId |

## Step by step

1. Open ifc-2-SLPK and drop `rac_basic_sample_project.ifc`. It has no `IfcMapConversion`, so it must be georeferenced.
2. Choose one of the georeferencing methods:
   - **Reference points:** click a corner of the building in the 3D view, then click **Map** and place it on the satellite image. Add a second point to set the orientation, or type the rotation.
   - **Origin coordinates:** the link above uses this method, with EPSG 25830, easting 727555.56, northing 4370205.41, height 5 m and rotation 25°.
3. Create and download the SLPK, and publish it in ArcGIS Online or open it in SLPK Viewer.

The location is only for demonstration: the building is not there.
