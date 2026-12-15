Pod::Spec.new do |s|
  s.name = 'AppIconSwitcher'
  s.version = '1.0.0'
  s.summary = 'Oakawol alternate app icon switcher'
  s.description = 'Switches between alternate app icons bundled in the app.'
  s.author = 'Oakawol'
  s.homepage = 'https://oakawol.online'
  s.license = { type: 'MIT' }
  s.platforms = { ios: '15.5' }
  s.swift_version = '5.9'
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
