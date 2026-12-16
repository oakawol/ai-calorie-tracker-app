const { withDangerousMod } = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const MARKER = 'oakawol rive glog modulemap fix';
const SNIPPET = `
    # ${MARKER}
    glog_modulemap = File.join(installer.sandbox.public_headers.root, 'glog', 'glog.modulemap')
    if File.exist?(glog_modulemap)
      File.delete(glog_modulemap)
      File.write(glog_modulemap, <<~MODULEMAP)
        module glog {
          textual header "glog/log_severity.h"
          textual header "glog/logging.h"
          textual header "glog/raw_logging.h"
          textual header "glog/stl_logging.h"
          textual header "glog/vlog_is_on.h"
          export *
        }
      MODULEMAP
    end
`;

function withRiveIosFix(config) {
  return withDangerousMod(config, ['ios', async cfg => {
    const podfilePath = path.join(cfg.modRequest.platformProjectRoot, 'Podfile');
    let podfile = fs.readFileSync(podfilePath, 'utf8');
    if (!podfile.includes(MARKER)) {
      const anchor = 'react_native_post_install(';
      const anchorIndex = podfile.indexOf(anchor);
      if (anchorIndex === -1) {
        throw new Error('Podfile post_install anchor not found for Rive iOS fix.');
      }
      const closeMatch = /\n\s*\)\n/.exec(podfile.slice(anchorIndex));
      if (!closeMatch) {
        throw new Error('Podfile post_install closing line not found for Rive iOS fix.');
      }
      const insertAt = anchorIndex + closeMatch.index + closeMatch[0].length;
      podfile = podfile.slice(0, insertAt) + SNIPPET + podfile.slice(insertAt);
      fs.writeFileSync(podfilePath, podfile);
    }
    return cfg;
  }]);
}

module.exports = withRiveIosFix;
