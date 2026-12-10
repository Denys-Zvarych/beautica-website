// Layout `deferLatin`: the Nunito Latin faces load after the window load event, so their bytes never compete with the hero poster (LCP).
import href from "../styles/fonts-deferred.css?url";
addEventListener("load", () => document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href })));
