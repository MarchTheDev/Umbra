import { useEffect, useState } from "react";
import { api, type Update } from "./api";

/** Whether Umbra looks for a new version by itself when it starts. */
export const looksByItself = () => localStorage.getItem("updates") !== "off";
export const setLooksByItself = (on: boolean) => localStorage.setItem("updates", on ? "on" : "off");

export interface Updates {
  found: Update | null;
  /** Whether the message about it is still on the screen. */
  told: boolean;
  /** What is going on, or how it ended. */
  state: "" | "looking" | "newest" | "installing" | "handed over";
  /** How much is downloaded, in percent. */
  share: number;
  problem: string;
  look: () => Promise<void>;
  later: () => void;
  install: () => Promise<void>;
}

export function useUpdates(): Updates {
  const [found, setFound] = useState<Update | null>(null);
  const [told, setTold] = useState(false);
  const [state, setState] = useState<Updates["state"]>("");
  const [share, setShare] = useState(0);
  const [problem, setProblem] = useState("");
  // Without asking for it nobody wants to hear that it failed, such as when there is no internet.
  useEffect(() => {
    if (looksByItself()) api.findUpdate().then((update) => { setFound(update); setTold(!!update); }, () => undefined);
  }, []);
  const look = async () => {
    setState("looking");
    setProblem("");
    try {
      const update = await api.findUpdate();
      setFound(update);
      setState(update ? "" : "newest");
    } catch (error) {
      setProblem(String(error));
      setState("");
    }
  };
  const install = async () => {
    setState("installing");
    setShare(0);
    setProblem("");
    try {
      await api.installUpdate(setShare);
      // Only a package comes this far. Otherwise Umbra has started again by now.
      setState("handed over");
    } catch (error) {
      setProblem(String(error));
      setState("");
    }
  };
  return { found, told, state, share, problem, look, later: () => setTold(false), install };
}
