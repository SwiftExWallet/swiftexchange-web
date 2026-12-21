import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useAppAvailabilityStore } from '../../../store/appAvailabilityStore';
import { useGeolocationStore } from '../../../store/geolocationStore';
import { isLocationRestricted } from '../../../utils/geolocationUtils';

export const useGeolocationGuard = (restrictedLocations: string[]) => {
  const {
    location,
    isLoading: isGeoLoading,
    isError,
    fetchLocation,
  } = useGeolocationStore(
    useShallow(s => ({
      location: s.location,
      isLoading: s.isLoading,
      isError: s.isError,
      fetchLocation: s.fetchLocation,
    }))
  );
  const {
    availability,
    isLoading: isAppLoading,
    isError: isAppError,
    fetchAvailability,
  } = useAppAvailabilityStore(
    useShallow(s => ({
      availability: s.availability,
      isLoading: s.isLoading,
      isError: s.isError,
      fetchAvailability: s.fetchAvailability,
    }))
  );

  useEffect(() => {
    if (!location && !isGeoLoading && !isError) {
      fetchLocation();
    }
    if (!availability && !isAppLoading && !isAppError) {
      fetchAvailability();
    }
  }, [
    location,
    isGeoLoading,
    isError,
    fetchLocation,
    availability,
    isAppLoading,
    isAppError,
    fetchAvailability,
  ]);

  // Backend /app-available isRestricted flag takes precedence if true
  const isBackendRestricted = availability?.isRestricted === true;
  const isClientRestricted = isLocationRestricted(location, restrictedLocations);

  const isRestricted = isBackendRestricted || isClientRestricted;

  return {
    isRestricted,
    location,
    isLoading: isGeoLoading || isAppLoading,
    error: isError,
    availability,
  };
};
