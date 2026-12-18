import candidate from "../worker.candidate.mjs";
import fixture,{auth} from "./generated-fixture.mjs";
import {makeQa} from "./probe-driver.mjs";
export default makeQa(candidate,fixture,auth);
