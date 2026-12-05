package com.example.fashion_backend;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.core.env.Profiles;

@SpringBootApplication
public class FashionBackendApplication {

	public static void main(String[] args) {
		var application = new SpringApplication(FashionBackendApplication.class);
		application.addInitializers(context -> {
			var environment = context.getEnvironment();
			if (environment.acceptsProfiles(Profiles.of("taxonomy-test"))) {
				String testDatabase = "jdbc:postgresql://127.0.0.1:55459/5sman_taxonomy_test";
				String datasourceUrl = environment.getProperty("spring.datasource.url");
				String flywayUrl = environment.getProperty("spring.flyway.url", testDatabase);
				if (!testDatabase.equals(datasourceUrl) || !testDatabase.equals(flywayUrl)) {
					throw new IllegalStateException("taxonomy-test requires the isolated PostgreSQL database on port 55459");
				}
			}
		});
		application.run(args);
	}
}
