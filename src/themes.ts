import { z } from "zod";
export const themeSchema = z.object({
  name: z.string().min(1).max(30),
  environment: z.enum(["classroom", "mars", "studio"]),
  sky: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  ground: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  wall: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  accent: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  centralObject: z.enum(["dog", "rover", "prototype"]),
  props: z.array(z.enum(["plants", "screens", "rocks", "antenna"])).max(4),
  preset: z.enum(["mars-dome"]).optional(),
});
export type ThemeConfig = z.infer<typeof themeSchema>;
export type ThemeChoice = "classroom" | "mars" | "mars-dome" | "generated";
export const presets: Record<"classroom" | "mars" | "mars-dome", ThemeConfig> =
  {
  classroom: {
    name: "讨论教室",
    environment: "classroom",
    sky: "#edeaf2",
    ground: "#d3cedc",
    wall: "#f7f5fa",
    accent: "#af8dd1",
    centralObject: "dog",
    props: [],
  },
  mars: {
    name: "火星基地",
    environment: "mars",
    sky: "#503b46",
    ground: "#b16d51",
    wall: "#c3a38d",
    accent: "#ec9c60",
    centralObject: "rover",
    props: ["rocks", "antenna"],
  },
  "mars-dome": {
    name: "火星科研穹顶",
    environment: "mars",
    preset: "mars-dome",
    sky: "#dfb493",
    ground: "#8d5335",
    wall: "#c9a98e",
    accent: "#ffb35c",
    centralObject: "rover",
    props: [],
  },
};
