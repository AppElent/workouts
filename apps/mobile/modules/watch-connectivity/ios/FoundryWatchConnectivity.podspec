# The phone half of the watch handoff (APP-1178): hands the watch device key
# to the Foundry watch app over WatchConnectivity. Autolinked from `modules/`.
Pod::Spec.new do |s|
  s.name           = 'FoundryWatchConnectivity'
  s.version        = '1.0.0'
  s.summary        = 'Hands the watch device key to the Foundry watch app over WatchConnectivity.'
  s.author         = 'AppElent'
  s.homepage       = 'https://github.com/AppElent/workouts'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'WatchConnectivity'
  s.source_files   = '**/*.swift'
end
