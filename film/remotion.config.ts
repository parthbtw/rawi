// Settings for the Remotion Studio preview. The scripts in scripts/ pass their own options.
import { Config } from "@remotion/cli/config";

Config.setEntryPoint("src/index.ts");
Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
