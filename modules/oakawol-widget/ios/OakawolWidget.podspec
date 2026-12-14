Pod::Spec.new do |s|
  s.name = 'OakawolWidget'
  s.version = '1.0.0'
  s.summary = 'Oakawol home screen widget data bridge'
  s.description = 'Writes the daily nutrition snapshot to the Oakawol App Group and reloads WidgetKit timelines.'
  s.author = 'Oakawol'
  s.homepage = 'https://oakawol.online'
  s.license = { type: 'MIT' }
  s.platforms = { ios: '16.0' }
  s.swift_version = '5.9'
  s.source = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
