import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger, RequestMethod, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { envs } from './config';
import { GlobalExceptionFilter } from './shared/exceptions/filters/global-exception.filter';

const logger = new Logger('Bootstrap');

async function bootstrap() {
  const app = await NestFactory.create(AppModule);

  app.setGlobalPrefix('api/v1', {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });

  app.use(cookieParser());

  // Credentials (cookies) require an explicit origin allow-list; wildcard is
  // deliberately not used with `credentials: true`.
  app.enableCors({
    origin: envs.corsOrigins,
    credentials: true,
  });

  app.useGlobalFilters(new GlobalExceptionFilter());

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('Votium API')
    .setDescription('Electronic voting system API')
    .setVersion('1.0')
    .addCookieAuth(envs.authCookieName)
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, { useGlobalPrefix: true });

  await app.listen(envs.port);
  logger.log(`Server is running on port ${envs.port}`);
}

bootstrap().catch((error) => {
  logger.error('Error during application bootstrap', error);
  process.exit(1);
});
