# Database diagram

Convex makes a diagram from the schema deployed to each database. Open the deployment dashboard and select **Schema**. The diagram shows tables, fields, and links made with `v.id(...)`.

| Environment | Convex dashboard |
| --- | --- |
| Production | [careful-cheetah-951](https://dashboard.convex.dev/d/careful-cheetah-951) |
| Public demo | [acoustic-corgi-662](https://dashboard.convex.dev/d/acoustic-corgi-662) |
| Development | [effervescent-lyrebird-276](https://dashboard.convex.dev/d/effervescent-lyrebird-276) |

The source schema is [`convex/schema.ts`](../convex/schema.ts). The dashboard shows the schema last deployed to that environment, so it can differ from the local file. See the [Convex Schema page guide](https://docs.convex.dev/dashboard/deployments/schema) for diagram controls.
